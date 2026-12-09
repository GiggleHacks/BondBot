"""Persistent in-container CDP daemon & in-process page-browser runner for control.py.

Keeps a warm browser-level CDP WebSocket session open per Chromium debug port so:
  1. Geo-profile overrides (Emulation.setTimezoneOverride, setLocaleOverride,
     setUserAgentOverride with acceptLanguage) stay active across navigations and
     never revert when short-lived CLI commands exit.
  2. Stealth WebGL renderer hygiene runs on new documents when no hardware GPU is passed.
  3. Network request tracking stays warm in-process.
  4. POST /v1/browser executes rakazo-page-browser in-process without docker exec or
     Python startup overhead.
"""

from __future__ import annotations

import contextlib
import importlib.machinery
import importlib.util
import io
import json
import os
import threading
import time
from typing import Any

PAGE_BROWSER_PATH = os.environ.get("RAKAZO_PAGE_BROWSER_PATH") or "/usr/local/bin/rakazo-page-browser"
GEO_PROFILE_PATH = os.environ.get("RAKAZO_GEO_PROFILE_PATH") or "/tmp/rakazo/geo-profile.json"

_WEBGL_STEALTH_JS = """(() => {
  try {
    const patch = (proto) => {
      if (!proto || !proto.getParameter || proto.__rakazoWebglPatched) return;
      const orig = proto.getParameter;
      proto.getParameter = function(param) {
        const val = orig.call(this, param);
        if (param === 37445 && typeof val === 'string' && /Google Inc\\./i.test(val)) {
          return 'Intel Inc.';
        }
        if (param === 37446 && typeof val === 'string' && /SwiftShader/i.test(val)) {
          return 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6)';
        }
        return val;
      };
      proto.__rakazoWebglPatched = true;
    };
    patch(typeof WebGLRenderingContext !== 'undefined' ? WebGLRenderingContext.prototype : null);
    patch(typeof WebGL2RenderingContext !== 'undefined' ? WebGL2RenderingContext.prototype : null);
  } catch (_) {}
})();"""

_MODULE_LOCK = threading.Lock()
_PAGE_BROWSER_MOD: Any = None
_STDOUT_LOCK = threading.Lock()


def load_page_browser_module() -> Any:
    """Import /usr/local/bin/rakazo-page-browser once and cache it in-process."""
    global _PAGE_BROWSER_MOD
    with _MODULE_LOCK:
        if _PAGE_BROWSER_MOD is not None:
            return _PAGE_BROWSER_MOD
        if not os.path.isfile(PAGE_BROWSER_PATH):
            raise RuntimeError(f"page browser helper missing: {PAGE_BROWSER_PATH}")
        loader = importlib.machinery.SourceFileLoader("rakazo_page_browser_mod", PAGE_BROWSER_PATH)
        spec = importlib.util.spec_from_loader(loader.name, loader)
        if spec is None:
            raise RuntimeError("could not build spec for rakazo-page-browser")
        module = importlib.util.module_from_spec(spec)
        loader.exec_module(module)
        _PAGE_BROWSER_MOD = module
        return module


def _stealth_webgl_enabled() -> bool:
    stealth = (os.environ.get("RAKAZO_BROWSER_STEALTH") or "1").strip().lower()
    if stealth in ("0", "false", "no", "off"):
        return False
    return (os.environ.get("RAKAZO_BROWSER_GPU") or "").strip() != "1"


def _geo_mtime() -> float:
    try:
        return os.path.getmtime(GEO_PROFILE_PATH)
    except OSError:
        return 0.0


class PersistentCdpSession:
    """Long-lived CDP browser connection keeping geo-profile and stealth hooks active."""

    def __init__(self, port: int) -> None:
        self.port = port
        self._lock = threading.Lock()
        self._client: Any = None
        self._sessions: dict[str, str] = {}  # targetId -> sessionId
        self._last_geo_mtime: float = -1.0
        self._inflight_requests: dict[str, set[str]] = {}
        self._stealth_injected: set[str] = set()

    def close(self) -> None:
        with self._lock:
            if self._client is not None:
                with contextlib.suppress(Exception):
                    self._client.close()
                self._client = None
            self._sessions.clear()
            self._inflight_requests.clear()
            self._stealth_injected.clear()
            self._last_geo_mtime = -1.0

    def _ensure_connected_locked(self, mod: Any) -> bool:
        if self._client is not None:
            return True
        try:
            ws_url = mod.discover_ws_url(self.port)
            client = mod.CdpClient(ws_url)
            client.connect()
            client.call(
                "Target.setAutoAttach",
                {"autoAttach": True, "waitForDebuggerOnStart": False, "flatten": True},
                timeout_s=2.0,
            )
            self._client = client
            self._sessions.clear()
            self._stealth_injected.clear()
            self._last_geo_mtime = -1.0
            return True
        except Exception:  # noqa: BLE001
            self._client = None
            return False

    def _apply_to_session_locked(self, mod: Any, session_id: str, apply_geo: bool) -> None:
        if self._client is None:
            return
        if apply_geo:
            with contextlib.suppress(Exception):
                mod.apply_geo_profile(self._client, session_id)
        if _stealth_webgl_enabled() and session_id not in self._stealth_injected:
            with contextlib.suppress(Exception):
                self._client.call("Page.enable", session_id=session_id, timeout_s=1.5)
                self._client.call(
                    "Page.addScriptToEvaluateOnNewDocument",
                    {"source": _WEBGL_STEALTH_JS},
                    session_id=session_id,
                    timeout_s=1.5,
                )
                self._stealth_injected.add(session_id)

    def sync_once(self) -> bool:
        """Attach to active page targets and push geo-profile overrides if needed."""
        try:
            mod = load_page_browser_module()
        except Exception:  # noqa: BLE001
            return False

        with self._lock:
            if not self._ensure_connected_locked(mod):
                return False
            try:
                assert self._client is not None
                targets_resp = self._client.call("Target.getTargets", timeout_s=2.0)
                target_infos = targets_resp.get("targetInfos") or []
                live_pages = {
                    str(t.get("targetId"))
                    for t in target_infos
                    if isinstance(t, dict) and t.get("type") == "page" and t.get("targetId")
                }
                for gone in list(self._sessions):
                    if gone not in live_pages:
                        sid = self._sessions.pop(gone, None)
                        if sid:
                            self._stealth_injected.discard(sid)
                            self._inflight_requests.pop(sid, None)

                mtime = _geo_mtime()
                geo_changed = mtime != self._last_geo_mtime
                has_geo = mtime > 0.0 and mod.load_geo_profile() is not None

                for tid in live_pages:
                    newly_attached = False
                    sid = self._sessions.get(tid)
                    if not sid:
                        attached = self._client.call(
                            "Target.attachToTarget",
                            {"targetId": tid, "flatten": True},
                            timeout_s=2.0,
                        )
                        sid = str(attached.get("sessionId") or "")
                        if not sid:
                            continue
                        self._sessions[tid] = sid
                        newly_attached = True
                    if newly_attached or (geo_changed and has_geo):
                        self._apply_to_session_locked(mod, sid, apply_geo=has_geo)

                self._last_geo_mtime = mtime
                return True
            except Exception:  # noqa: BLE001
                with contextlib.suppress(Exception):
                    if self._client is not None:
                        self._client.close()
                self._client = None
                self._sessions.clear()
                self._stealth_injected.clear()
                self._last_geo_mtime = -1.0
                return False


class CdpDaemonManager:
    """Manages persistent CDP sessions across display ports and runs browser commands in-process."""

    def __init__(self) -> None:
        self._guard = threading.Lock()
        self._sessions: dict[int, PersistentCdpSession] = {}
        self._port_locks: dict[int, threading.Lock] = {}
        self._watcher_started = False

    def _session_for(self, port: int) -> PersistentCdpSession:
        with self._guard:
            sess = self._sessions.get(port)
            if sess is None:
                sess = PersistentCdpSession(port)
                self._sessions[port] = sess
            return sess

    def _port_lock(self, port: int) -> threading.Lock:
        with self._guard:
            lock = self._port_locks.get(port)
            if lock is None:
                lock = threading.Lock()
                self._port_locks[port] = lock
            return lock

    def track_port(self, port: int) -> None:
        self._session_for(port)

    def ensure_geo(self, port: int) -> bool:
        return self._session_for(port).sync_once()

    def start_watcher(self, default_port: int = 9222) -> None:
        with self._guard:
            if self._watcher_started:
                return
            self._watcher_started = True
            self._sessions.setdefault(default_port, PersistentCdpSession(default_port))

        def loop() -> None:
            while True:
                with self._guard:
                    sessions = list(self._sessions.values())
                for sess in sessions:
                    with contextlib.suppress(Exception):
                        sess.sync_once()
                time.sleep(2.0)

        threading.Thread(target=loop, daemon=True, name="rakazo-cdp-daemon").start()

    def run_browser_command(
        self,
        command: str,
        payload: dict[str, Any],
        *,
        display: str,
        cdp_port: int,
        upload_max_bytes: str | None = None,
    ) -> tuple[int, Any]:
        """Run a rakazo-page-browser command in-process while keeping persistent CDP overrides warm."""
        mod = load_page_browser_module()
        self.track_port(cdp_port)
        with self._port_lock(cdp_port):
            self._session_for(cdp_port).sync_once()
            buf = io.StringIO()
            with _STDOUT_LOCK:
                prev_display = os.environ.get("DISPLAY")
                prev_port = os.environ.get("RAKAZO_CDP_PORT")
                prev_upload = os.environ.get("RAKAZO_BROWSER_UPLOAD_MAX_BYTES")
                os.environ["DISPLAY"] = display
                os.environ["RAKAZO_CDP_PORT"] = str(cdp_port)
                if upload_max_bytes is not None:
                    os.environ["RAKAZO_BROWSER_UPLOAD_MAX_BYTES"] = str(upload_max_bytes)
                elif "RAKAZO_BROWSER_UPLOAD_MAX_BYTES" in os.environ:
                    os.environ.pop("RAKAZO_BROWSER_UPLOAD_MAX_BYTES", None)
                try:
                    with contextlib.redirect_stdout(buf):
                        code = int(
                            mod.run(
                                [PAGE_BROWSER_PATH, command],
                                in_process_args=payload,
                                in_process_port=cdp_port,
                            )
                        )
                finally:
                    if prev_display is None:
                        os.environ.pop("DISPLAY", None)
                    else:
                        os.environ["DISPLAY"] = prev_display
                    if prev_port is None:
                        os.environ.pop("RAKAZO_CDP_PORT", None)
                    else:
                        os.environ["RAKAZO_CDP_PORT"] = prev_port
                    if prev_upload is None:
                        os.environ.pop("RAKAZO_BROWSER_UPLOAD_MAX_BYTES", None)
                    else:
                        os.environ["RAKAZO_BROWSER_UPLOAD_MAX_BYTES"] = prev_upload
            # Refresh persistent CDP session right after navigation/new tabs so geo-profile stays pinned.
            self._session_for(cdp_port).sync_once()
            text = buf.getvalue().strip()
            try:
                parsed = json.loads(text) if text else {}
            except json.JSONDecodeError:
                parsed = {"ok": False, "error": text or "Page browser returned invalid JSON"}
            return code, parsed


DAEMON = CdpDaemonManager()
