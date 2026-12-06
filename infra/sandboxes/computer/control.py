#!/usr/bin/python3 -I
"""Token-auth desktop control for the Rakazo supervisor."""

import base64
import ctypes
import hmac
import importlib.util
import json
import os
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

TOKEN = os.environ.get("RAKAZO_COMPUTER_CONTROL_TOKEN", "")
DISPLAY_MODE = (os.environ.get("RAKAZO_COMPUTER_DISPLAY_MODE") or "always").strip().lower()
DISPLAY_CTL = os.environ.get("RAKAZO_DISPLAY_CTL") or "/usr/local/bin/rakazo-display-ctl"
try:
    DISPLAY_IDLE_SEC = max(0, int(os.environ.get("RAKAZO_COMPUTER_DISPLAY_IDLE_SEC") or "300"))
except ValueError:
    DISPLAY_IDLE_SEC = 300
LAST_DISPLAY_ACTIVITY = time.monotonic()
DISPLAY_ACTIVITY_LOCK = threading.Lock()
# Commands this server starts are found only in the image's folders, never in the user's
# ~/.local/bin, and never get the control token.
CHILD_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"


def child_env(display):
    env = {key: value for key, value in os.environ.items() if key != "RAKAZO_COMPUTER_CONTROL_TOKEN"}
    return {**env, "PATH": CHILD_PATH, "DISPLAY": display}
MAX_BODY_BYTES = 256 * 1024
MAX_ARGV = 32
MAX_ARG_LEN = 16_384
KNOWN_LAUNCH = frozenset(
    {
        "rakazo-browser",
        "xterm",
    }
)
# Focus-or-launch wraps KNOWN_LAUNCH launchers: rakazo-focus-or-launch <launcher> [uri].
FOCUS_OR_LAUNCH = "rakazo-focus-or-launch"
CONTROL_TIMEOUT_SEC = 10
LAUNCH_SPAWN_POLL_SEC = 0.2
# A live browser opens a URL in this process, then exits. rakazo-browser caps the
# profile scan at 0.4s and that forward at 1.6s. This poll outlasts both, plus a
# little shell, so a forward that fails after the scan is not reported as success.
BROWSER_OPEN_POLL_SEC = 2.4
NATIVE_CAPTURES = {}
NATIVE_LOCK = threading.Lock()
DISPLAY_LOCKS = {}
DISPLAY_LOCKS_GUARD = threading.Lock()


def display_lock(display):
    with DISPLAY_LOCKS_GUARD:
        lock = DISPLAY_LOCKS.get(display)
        if lock is None:
            lock = threading.Lock()
            DISPLAY_LOCKS[display] = lock
        return lock


_CDP_DAEMON = None
_CDP_DAEMON_LOCK = threading.Lock()


def get_cdp_daemon():
    """Load the persistent CDP daemon helper lazily from /usr/local/lib/rakazo or sibling dir."""
    global _CDP_DAEMON
    with _CDP_DAEMON_LOCK:
        if _CDP_DAEMON is not None:
            return _CDP_DAEMON
        candidates = [
            "/usr/local/lib/rakazo/cdp_daemon.py",
            os.path.join(os.path.dirname(os.path.abspath(__file__)), "cdp_daemon.py"),
        ]
        for path in candidates:
            if not os.path.isfile(path):
                continue
            try:
                spec = importlib.util.spec_from_file_location("rakazo_cdp_daemon", path)
                if spec and spec.loader:
                    mod = importlib.util.module_from_spec(spec)
                    spec.loader.exec_module(mod)
                    _CDP_DAEMON = mod.DAEMON
                    return _CDP_DAEMON
            except Exception:
                continue
        return None


class NativeCapture:
    """Persistent MIT-SHM frame source with native PNG/JPEG encoding, previews, and X11 queries."""

    def __init__(self, display):
        library = ctypes.CDLL("/usr/local/lib/librakazo-xcapture.so")
        library.rakazo_xcapture_open.argtypes = [ctypes.c_char_p]
        library.rakazo_xcapture_open.restype = ctypes.c_void_p
        library.rakazo_xcapture_png.argtypes = [
            ctypes.c_void_p,
            ctypes.POINTER(ctypes.POINTER(ctypes.c_ubyte)),
            ctypes.POINTER(ctypes.c_size_t),
            ctypes.POINTER(ctypes.c_int),
            ctypes.POINTER(ctypes.c_int),
        ]
        library.rakazo_xcapture_png.restype = ctypes.c_int
        self._has_jpeg = hasattr(library, "rakazo_xcapture_jpeg")
        if self._has_jpeg:
            library.rakazo_xcapture_jpeg.argtypes = [
                ctypes.c_void_p,
                ctypes.c_int,
                ctypes.POINTER(ctypes.POINTER(ctypes.c_ubyte)),
                ctypes.POINTER(ctypes.c_size_t),
                ctypes.POINTER(ctypes.c_int),
                ctypes.POINTER(ctypes.c_int),
            ]
            library.rakazo_xcapture_jpeg.restype = ctypes.c_int
        self._has_preview = hasattr(library, "rakazo_xcapture_preview_jpeg")
        if self._has_preview:
            library.rakazo_xcapture_preview_jpeg.argtypes = [
                ctypes.c_void_p,
                ctypes.c_int,
                ctypes.c_int,
                ctypes.POINTER(ctypes.POINTER(ctypes.c_ubyte)),
                ctypes.POINTER(ctypes.c_size_t),
                ctypes.POINTER(ctypes.c_int),
                ctypes.POINTER(ctypes.c_int),
            ]
            library.rakazo_xcapture_preview_jpeg.restype = ctypes.c_int
        self._has_xquery = hasattr(library, "rakazo_xquery_state")
        if self._has_xquery:
            library.rakazo_xquery_state.argtypes = [
                ctypes.c_void_p,
                ctypes.POINTER(ctypes.c_int),
                ctypes.POINTER(ctypes.c_int),
                ctypes.POINTER(ctypes.c_int),
                ctypes.POINTER(ctypes.c_int),
                ctypes.POINTER(ctypes.c_int),
                ctypes.POINTER(ctypes.c_ulong),
                ctypes.c_char_p,
                ctypes.c_size_t,
            ]
            library.rakazo_xquery_state.restype = ctypes.c_int
        library.rakazo_xcapture_damage.argtypes = [
            ctypes.c_void_p,
            ctypes.POINTER(ctypes.c_int),
            ctypes.POINTER(ctypes.c_int),
            ctypes.POINTER(ctypes.c_int),
            ctypes.POINTER(ctypes.c_int),
        ]
        library.rakazo_xcapture_damage.restype = ctypes.c_int
        library.rakazo_xinput_argv.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.POINTER(ctypes.c_char_p)]
        library.rakazo_xinput_argv.restype = ctypes.c_int
        library.rakazo_xcapture_close.argtypes = [ctypes.c_void_p]
        library.rakazo_xcapture_close.restype = None
        context = library.rakazo_xcapture_open(display.encode("utf-8"))
        if not context:
            raise RuntimeError("MIT-SHM capture is unavailable")
        self.library = library
        self.context = context

    def query_state(self):
        """Query root dimensions, cursor position, and active window/title natively via X11."""
        if not self._has_xquery or not self.context:
            return None
        width, height = ctypes.c_int(0), ctypes.c_int(0)
        cursor_x, cursor_y = ctypes.c_int(0), ctypes.c_int(0)
        has_cursor = ctypes.c_int(0)
        active_window = ctypes.c_ulong(0)
        title_buf = ctypes.create_string_buffer(512)
        if self.library.rakazo_xquery_state(
            self.context,
            ctypes.byref(width),
            ctypes.byref(height),
            ctypes.byref(cursor_x),
            ctypes.byref(cursor_y),
            ctypes.byref(has_cursor),
            ctypes.byref(active_window),
            title_buf,
            len(title_buf),
        ):
            raise RuntimeError("native X11 query failed")
        return {
            "width": width.value,
            "height": height.value,
            "cursor": {"x": cursor_x.value, "y": cursor_y.value} if has_cursor.value else None,
            "window": str(active_window.value) if active_window.value else "",
            "title": title_buf.value.decode("utf-8", "replace"),
        }

    def copy(self, fmt="png", quality=80):
        buf = ctypes.POINTER(ctypes.c_ubyte)()
        buf_size = ctypes.c_size_t()
        width, height = ctypes.c_int(), ctypes.c_int()
        use_jpeg = fmt == "jpeg" and self._has_jpeg
        if use_jpeg:
            rc = self.library.rakazo_xcapture_jpeg(
                self.context,
                int(quality),
                ctypes.byref(buf),
                ctypes.byref(buf_size),
                ctypes.byref(width),
                ctypes.byref(height),
            )
            mime = "image/jpeg"
        else:
            rc = self.library.rakazo_xcapture_png(
                self.context,
                ctypes.byref(buf),
                ctypes.byref(buf_size),
                ctypes.byref(width),
                ctypes.byref(height),
            )
            mime = "image/png"
        if rc:
            raise RuntimeError("MIT-SHM screen capture failed")
        damage = (ctypes.c_int(), ctypes.c_int(), ctypes.c_int(), ctypes.c_int())
        changed = self.library.rakazo_xcapture_damage(
            self.context, *(ctypes.byref(value) for value in damage)
        )
        return (
            ctypes.string_at(buf, buf_size.value),
            mime,
            width.value,
            height.value,
            ({"x": damage[0].value, "y": damage[1].value, "width": damage[2].value, "height": damage[3].value}
             if changed else None),
        )

    def preview_jpeg(self, max_width=480, quality=65):
        if not self._has_preview or not self.context:
            raise RuntimeError("native preview capture unavailable")
        buf = ctypes.POINTER(ctypes.c_ubyte)()
        buf_size = ctypes.c_size_t()
        width, height = ctypes.c_int(), ctypes.c_int()
        if self.library.rakazo_xcapture_preview_jpeg(
            self.context,
            int(max_width),
            int(quality),
            ctypes.byref(buf),
            ctypes.byref(buf_size),
            ctypes.byref(width),
            ctypes.byref(height),
        ):
            raise RuntimeError("MIT-SHM preview capture failed")
        return ctypes.string_at(buf, buf_size.value), width.value, height.value

    def act(self, argv):
        if not self.context:
            return -1
        encoded = (ctypes.c_char_p * len(argv))(*(value.encode("utf-8") for value in argv))
        return self.library.rakazo_xinput_argv(self.context, len(argv), encoded)

    def close(self):
        context = self.context
        self.context = None
        if context:
            self.library.rakazo_xcapture_close(context)


def native_capture(display, reset=False):
    if reset:
        drop_native_capture(display)
    existing = NATIVE_CAPTURES.get(display)
    if existing is not None:
        return existing
    try:
        capture = NativeCapture(display)
    except (OSError, RuntimeError):
        return None
    NATIVE_CAPTURES[display] = capture
    return capture


def drop_native_capture(display):
    stale = NATIVE_CAPTURES.pop(display, None)
    if stale is not None:
        stale.close()


def _is_int_string(value):
    if not value or value[0] == "-":
        return value[1:].isdigit() if len(value) > 1 else False
    return value.isdigit()


def allowed_xdotool_argv(argv):
    """Only xdotool forms emitted by containerActionStep / xdotoolCommand."""
    if len(argv) < 4 or argv[2] != "xdotool":
        return False
    op = argv[3]
    if op == "key":
        return len(argv) == 6 and argv[4] == "--clearmodifiers" and argv[5] != ""
    if op == "mousemove":
        if len(argv) == 7 and argv[4] == "--" and _is_int_string(argv[5]) and _is_int_string(argv[6]):
            return True
        if (
            len(argv) == 11
            and argv[4] == "--"
            and ASCII_INT.fullmatch(argv[5])
            and ASCII_INT.fullmatch(argv[6])
            and _allowed_wheel(argv[7:])
        ):
            return True
        return (
            len(argv) == 9
            and argv[4] == "--"
            and _is_int_string(argv[5])
            and _is_int_string(argv[6])
            and argv[7] in ("mousedown", "click")
            and argv[8] in ("1", "3")
        )
    if op == "mouseup":
        return len(argv) == 5 and argv[4] in ("1", "3")
    if op == "type":
        return len(argv) == 7 and argv[4] == "--clearmodifiers" and argv[5] == "--"
    if op == "click":
        return len(argv) == 7 and _allowed_wheel(argv[3:])
    return False


# ASCII digits only: str.isdigit() also accepts characters such as "²" that int() rejects.
ASCII_INT = re.compile(r"-?[0-9]+")
ASCII_COUNT = re.compile(r"[0-9]+")


def _allowed_wheel(argv):
    """A wheel scroll: click --repeat N with the up (4), down (5), left (6) or right (7) button."""
    return (
        len(argv) == 4
        and argv[0] == "click"
        and argv[1] == "--repeat"
        and ASCII_COUNT.fullmatch(argv[2]) is not None
        and 1 <= int(argv[2]) <= 20
        and argv[3] in ("4", "5", "6", "7")
    )


def control_command_index(argv):
    """Locate the executable after the optional supervisor-owned browser profile."""
    return 3 if len(argv) > 2 and argv[2].startswith("RAKAZO_BROWSER_PROFILE=") else 2


def allowed_control_argv(argv, display):
    """Only supervisor-shaped argv for the locked display."""
    if not isinstance(argv, list) or not (3 <= len(argv) <= MAX_ARGV):
        return False
    if any(not isinstance(value, str) or len(value) > MAX_ARG_LEN or "\0" in value for value in argv):
        return False
    if argv[0] != "env" or argv[1] != f"DISPLAY={display}":
        return False
    index = control_command_index(argv)
    if index >= len(argv):
        return False
    command = argv[index]
    if index == 3:
        profile = argv[2].removeprefix("RAKAZO_BROWSER_PROFILE=")
        if not re.fullmatch(r"/home/rakazo/\.browser-profiles/chromium-bot-[a-f0-9]{32}", profile):
            return False
        if command not in ("xdg-open", "rakazo-browser", FOCUS_OR_LAUNCH):
            return False
    if command == "xdotool":
        return allowed_xdotool_argv(argv)
    if command == "xdg-open":
        return len(argv) == index + 2
    if command == FOCUS_OR_LAUNCH:
        return (
            len(argv) in (index + 2, index + 3)
            and argv[index + 1] in KNOWN_LAUNCH
            and (index == 2 or argv[index + 1] == "rakazo-browser")
        )
    if "/" in command or command not in KNOWN_LAUNCH:
        return False
    return len(argv) in (index + 1, index + 2)


# The wrapper bounds each wmctrl call at 5s and may also wait out a browser
# forward. Wait for it to exit so a slow listing is not reported as success.
# computerControlTimeoutMs adds this per focus step on top of its 15s base.
FOCUS_COMPLETION_SEC = 5 + BROWSER_OPEN_POLL_SEC + 5 + 1


def is_long_lived_control(argv):
    """Apps and openers that must not be waited on under display_lock.

    The focus wrapper exits after it raises a window or detaches a spawn, so
    the caller waits for that exit instead of treating the wrapper as the app.
    """
    command = argv[control_command_index(argv)]
    if command == FOCUS_OR_LAUNCH:
        return False
    return command == "xdg-open" or command in KNOWN_LAUNCH


def launch_spawn_poll_sec(argv):
    index = control_command_index(argv)
    command = argv[index]
    if command == FOCUS_OR_LAUNCH:
        # The wrapped launcher keeps its own poll bound through the wrapper.
        command = argv[index + 1] if len(argv) > index + 1 else ""
    if command == "rakazo-browser":
        return BROWSER_OPEN_POLL_SEC
    return LAUNCH_SPAWN_POLL_SEC


def run_control_argv(argv, display):
    """Run a fallback control command without holding the lock forever."""
    env = child_env(display)
    if argv[control_command_index(argv)] == FOCUS_OR_LAUNCH:
        try:
            result = subprocess.run(argv, env=env, timeout=FOCUS_COMPLETION_SEC)
        except subprocess.TimeoutExpired as error:
            raise RuntimeError("computer action timed out") from error
        if result.returncode:
            raise RuntimeError("computer action failed")
        return
    if is_long_lived_control(argv):
        child = subprocess.Popen(argv, env=env, start_new_session=True)
        try:
            code = child.wait(timeout=launch_spawn_poll_sec(argv))
        except subprocess.TimeoutExpired:
            threading.Thread(target=child.wait, daemon=True).start()
            return
        if code:
            raise RuntimeError("computer action failed")
        return
    try:
        result = subprocess.run(argv, env=env, timeout=CONTROL_TIMEOUT_SEC)
    except subprocess.TimeoutExpired as error:
        raise RuntimeError("computer action timed out") from error
    if result.returncode:
        raise RuntimeError("computer action failed")


def run_computer_step(display, argv):
    """Prefer the native connection; reopen it once if that X server is gone."""
    with NATIVE_LOCK:
        source = native_capture(display)
        handled = source.act(argv) if source else 0
        if handled < 0:
            source = native_capture(display, reset=True)
            handled = source.act(argv) if source else -1
            if handled < 0:
                drop_native_capture(display)
                handled = 0
    if not handled:
        run_control_argv(argv, display)


def capture(display, fmt="png", quality=80):
    env = child_env(display)
    image = None
    mime = "image/png"
    width = height = damage = None
    xstate = None
    with NATIVE_LOCK:
        source = native_capture(display)
        if source:
            try:
                encoded, mime, width, height, damage = source.copy(fmt=fmt, quality=quality)
                xstate = source.query_state()
                image = subprocess.CompletedProcess([], 0, encoded, b"")
            except RuntimeError:
                source = native_capture(display, reset=True)
                if source:
                    try:
                        encoded, mime, width, height, damage = source.copy(fmt=fmt, quality=quality)
                        xstate = source.query_state()
                        image = subprocess.CompletedProcess([], 0, encoded, b"")
                    except RuntimeError:
                        drop_native_capture(display)

    if xstate is not None:
        cursor_obj = xstate["cursor"]
        window = xstate["window"]
        title = xstate["title"]
    else:
        def output(argv, fallback=""):
            return subprocess.run(argv, env=env, capture_output=True, text=True).stdout.strip() or fallback

        geometry = output(["xdotool", "getdisplaygeometry"], "1280 800").split()
        cursor_raw = output(["xdotool", "getmouselocation", "--shell"])
        window = output(["xdotool", "getactivewindow"])
        title = output(["xdotool", "getwindowname", window]) if window else ""
        fields = dict(line.split("=", 1) for line in cursor_raw.splitlines() if "=" in line)
        cursor_obj = (
            {"x": int(fields["X"]), "y": int(fields["Y"])}
            if "X" in fields and "Y" in fields
            else None
        )
        if width is None or height is None:
            width, height = int(geometry[0]), int(geometry[1])

    if image is None:
        if fmt == "jpeg":
            image = subprocess.run(
                ["import", "-quality", str(int(quality)), "-window", "root", "jpeg:-"],
                env=env,
                capture_output=True,
            )
            mime = "image/jpeg"
        else:
            image = subprocess.run(
                ["import", "-define", "png:compression-level=3", "-window", "root", "png:-"],
                env=env,
                capture_output=True,
            )
            mime = "image/png"
        damage = None
    if image.returncode:
        raise RuntimeError(image.stderr.decode("utf-8", "replace") or "screen capture failed")
    return {
        "image": base64.b64encode(image.stdout).decode("ascii"),
        "mimeType": mime,
        "width": width,
        "height": height,
        **({"cursor": cursor_obj} if cursor_obj else {}),
        **({"activeWindow": {"id": window, **({"title": title} if title else {})}} if window else {}),
        **({"damage": damage} if damage else {}),
    }


def capture_preview(display, max_width=480, quality=65):
    """Capture a lightweight scaled JPEG thumbnail for the Fleet Wall."""
    max_width = max(64, min(int(max_width), 1920))
    quality = max(10, min(int(quality), 95))
    with NATIVE_LOCK:
        source = native_capture(display)
        if source:
            try:
                return source.preview_jpeg(max_width=max_width, quality=quality)
            except RuntimeError:
                source = native_capture(display, reset=True)
                if source:
                    try:
                        return source.preview_jpeg(max_width=max_width, quality=quality)
                    except RuntimeError:
                        drop_native_capture(display)
    env = child_env(display)
    result = subprocess.run(
        ["import", "-window", "root", "-resize", f"{max_width}x>", "-quality", str(quality), "jpeg:-"],
        env=env,
        capture_output=True,
        timeout=CONTROL_TIMEOUT_SEC,
    )
    if result.returncode != 0 or not result.stdout:
        raise RuntimeError(result.stderr.decode("utf-8", "replace") or "preview capture failed")
    return result.stdout, max_width, 0


def mark_display_activity():
    global LAST_DISPLAY_ACTIVITY
    with DISPLAY_ACTIVITY_LOCK:
        LAST_DISPLAY_ACTIVITY = time.monotonic()


def run_display_ctl(*args, timeout=20):
    env = {key: value for key, value in os.environ.items() if key != "RAKAZO_COMPUTER_CONTROL_TOKEN"}
    env["PATH"] = CHILD_PATH
    result = subprocess.run([DISPLAY_CTL, *args], env=env, capture_output=True, text=True, timeout=timeout)
    if result.returncode != 0:
        raise RuntimeError((result.stderr or result.stdout or "display control failed").strip())
    text = result.stdout.strip()
    if not text:
        return {"ok": True}
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return {"ok": True, "output": text}


def ensure_primary_display_awake(display):
    """Wake primary Xvfb/noVNC stack on demand when running in headless-first mode."""
    mark_display_activity()
    if DISPLAY_MODE != "on-demand" or display != ":1":
        return
    if not os.path.exists(DISPLAY_CTL):
        return
    run_display_ctl("start", timeout=25)


def display_idle_watchdog():
    """Put lazily-woken :1 display back to sleep when idle and no VNC viewer is attached."""
    while True:
        time.sleep(min(30, max(5, DISPLAY_IDLE_SEC // 4)))
        with DISPLAY_ACTIVITY_LOCK:
            idle_for = time.monotonic() - LAST_DISPLAY_ACTIVITY
        if idle_for < DISPLAY_IDLE_SEC:
            continue
        try:
            with display_lock(":1"):
                with DISPLAY_ACTIVITY_LOCK:
                    if time.monotonic() - LAST_DISPLAY_ACTIVITY < DISPLAY_IDLE_SEC:
                        continue
                status = run_display_ctl("status", timeout=10)
                if not status.get("running") or status.get("viewerConnected"):
                    continue
                result = run_display_ctl("stop", "--if-idle", timeout=15)
                if result.get("stopped"):
                    with NATIVE_LOCK:
                        drop_native_capture(":1")
        except Exception:
            pass


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def _authorized(self):
        return bool(TOKEN) and hmac.compare_digest(
            self.headers.get("Authorization", "").removeprefix("Bearer "), TOKEN
        )

    def _send_json(self, code, payload):
        encoded = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self):
        if not self._authorized():
            self.send_error(401)
            return
        parsed = urlsplit(self.path)
        if parsed.path == "/v1/display/status":
            try:
                self._send_json(200, run_display_ctl("status", timeout=10))
            except Exception as error:
                self._send_json(500, {"error": str(error)})
            return
        if parsed.path == "/v1/preview":
            try:
                qs = parse_qs(parsed.query)
                display = (qs.get("display") or [":1"])[0]
                if not re.fullmatch(r":[0-9]+", display):
                    raise RuntimeError("invalid display")
                width_req = int((qs.get("w") or ["480"])[0])
                quality_req = int((qs.get("q") or ["65"])[0])
                with display_lock(display):
                    # Preview is passive: do not wake a sleeping on-demand display just for a wall poll.
                    if DISPLAY_MODE == "on-demand" and display == ":1" and os.path.exists(DISPLAY_CTL):
                        status = run_display_ctl("status", timeout=5)
                        if not status.get("running"):
                            self.send_error(204)
                            return
                    jpeg_bytes, out_w, out_h = capture_preview(display, max_width=width_req, quality=quality_req)
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Preview-Width", str(out_w))
                self.send_header("X-Preview-Height", str(out_h))
                self.send_header("Content-Length", str(len(jpeg_bytes)))
                self.end_headers()
                self.wfile.write(jpeg_bytes)
            except Exception as error:
                self._send_json(500, {"error": str(error)})
            return
        self.send_error(404)

    def do_POST(self):
        if not self._authorized():
            self.send_error(401)
            return
        if self.path == "/v1/cdp/ensure-geo":
            try:
                length = int(self.headers.get("Content-Length", "0") or "0")
                if length < 0 or length > MAX_BODY_BYTES:
                    raise RuntimeError("request body too large")
                body = json.loads(self.rfile.read(length)) if length > 0 else {}
                cdp_port = int(body.get("cdpPort", 9222)) if isinstance(body, dict) else 9222
                daemon = get_cdp_daemon()
                applied = daemon.ensure_geo(cdp_port) if daemon else False
                self._send_json(200, {"ok": True, "applied": applied})
            except Exception as error:
                self._send_json(500, {"error": str(error)})
            return
        if self.path == "/v1/browser":
            try:
                length = int(self.headers.get("Content-Length", "0") or "0")
                if length < 0 or length > MAX_BODY_BYTES:
                    raise RuntimeError("request body too large")
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    raise RuntimeError("invalid browser payload")
                command = body.get("command")
                payload = body.get("payload")
                display = body.get("display", ":1")
                cdp_port = int(body.get("cdpPort", 9222))
                upload_max = body.get("uploadMaxBytes")
                if not isinstance(command, str) or command not in ("navigate", "snapshot", "act", "purchase_check"):
                    raise RuntimeError("invalid browser command")
                if not isinstance(payload, dict):
                    raise RuntimeError("invalid browser arguments")
                if not isinstance(display, str) or not re.fullmatch(r":[0-9]+", display):
                    raise RuntimeError("invalid display")
                if not (1024 <= cdp_port <= 65535):
                    raise RuntimeError("invalid cdpPort")
                daemon = get_cdp_daemon()
                if daemon is None:
                    self.send_error(404)
                    return
                mark_display_activity()
                code, result = daemon.run_browser_command(
                    command,
                    payload,
                    display=display,
                    cdp_port=cdp_port,
                    upload_max_bytes=str(upload_max) if upload_max is not None else None,
                )
                self._send_json(200, {"code": code, "result": result})
            except Exception as error:
                self._send_json(500, {"error": str(error)})
            return
        if self.path == "/v1/display/wake":
            try:
                with display_lock(":1"):
                    mark_display_activity()
                    run_display_ctl("start", timeout=25)
                    status = run_display_ctl("status", timeout=10)
                self._send_json(200, status)
            except Exception as error:
                self._send_json(500, {"error": str(error)})
            return
        if self.path == "/v1/display/sleep":
            try:
                length = int(self.headers.get("Content-Length", "0") or "0")
                if length < 0 or length > MAX_BODY_BYTES:
                    raise RuntimeError("request body too large")
                body = json.loads(self.rfile.read(length)) if length > 0 else {}
                args = ("stop", "--if-idle") if isinstance(body, dict) and body.get("ifIdle") else ("stop",)
                with display_lock(":1"):
                    result = run_display_ctl(*args, timeout=15)
                    if result.get("stopped"):
                        with NATIVE_LOCK:
                            drop_native_capture(":1")
                self._send_json(200, result)
            except Exception as error:
                self._send_json(500, {"error": str(error)})
            return
        if self.path != "/v1/desktop":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 0 or length > MAX_BODY_BYTES:
                raise RuntimeError("request body too large")
            body = json.loads(self.rfile.read(length))
            display = body.get("display", ":1")
            if not isinstance(display, str) or not re.fullmatch(r":[0-9]+", display):
                raise RuntimeError("invalid display")
            img_format = body.get("format", "png")
            if img_format not in ("png", "jpeg"):
                img_format = "png"
            img_quality = max(10, min(int(body.get("quality", 80)), 95))
            with display_lock(display):
                ensure_primary_display_awake(display)
                for step in body.get("steps", []):
                    if "waitMs" in step:
                        time.sleep(max(0, min(int(step["waitMs"]), 5000)) / 1000)
                        continue
                    argv = step.get("argv")
                    if not allowed_control_argv(argv, display):
                        raise RuntimeError("unsupported computer action")
                    run_computer_step(display, argv)
                settle_ms = max(0, min(int(body.get("settleMs", 0)), 5000))
                if settle_ms:
                    time.sleep(settle_ms / 1000)
                response = {"completed": len(body.get("steps", []))}
                if body.get("observe", True):
                    response["observation"] = capture(display, fmt=img_format, quality=img_quality)
            self._send_json(200, response)
        except Exception as error:
            self._send_json(500, {"error": str(error)})


if __name__ == "__main__":
    if DISPLAY_MODE == "on-demand" and DISPLAY_IDLE_SEC > 0 and os.path.exists(DISPLAY_CTL):
        threading.Thread(target=display_idle_watchdog, daemon=True).start()
    daemon = get_cdp_daemon()
    if daemon is not None:
        daemon.start_watcher(default_port=9222)
    ThreadingHTTPServer(("0.0.0.0", 7070), Handler).serve_forever()
