"""Active end-to-end tunnel reachability probes and legacy cleanup for rakazo-vpn-manager."""

from __future__ import annotations

import concurrent.futures
import re

from rakazo_vpn_profiles import parse_trace

TUNNEL_PROBE_INTERVAL = 30
TUNNEL_FAIL_TOLERANCE = 2
TRACE_URL = "https://1.1.1.1/cdn-cgi/trace"


def cleanup_legacy_single_tunnel(sh_fn, ipt: list[str], rule_prio: str) -> None:
    """Tear down the legacy single-tunnel wgrk setup cleanly if present."""
    while sh_fn([*ipt, "-t", "mangle", "-D", "PREROUTING", "-i", "rakazo-c+", "-j", "MARK", "--set-mark", "0x7100"])[0] == 0:
        pass
    while sh_fn([*ipt, "-t", "nat", "-D", "POSTROUTING", "-o", "wgrk", "-j", "MASQUERADE"])[0] == 0:
        pass
    while sh_fn([*ipt, "-t", "mangle", "-D", "FORWARD", "-o", "wgrk", "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu"])[0] == 0:
        pass
    while sh_fn(["ip", "rule", "del", "fwmark", "0x7100", "lookup", "7100", "priority", rule_prio])[0] == 0:
        pass
    sh_fn(["ip", "route", "flush", "table", "7100"])
    sh_fn(["ip", "link", "del", "wgrk"])


def trace_through(sh_fn, iface: str, max_time: int) -> tuple[str | None, str | None, int | None]:
    """One request out of the tunnel: where it came out, and the TCP round trip in ms."""
    rc, out, _ = sh_fn(
        ["curl", "-4", "-s", "--max-time", str(max_time), "--interface", iface,
         "-w", "\ntime_connect=%{time_connect}\n", TRACE_URL],
        timeout=max_time + 4,
    )
    if rc != 0 or not out:
        return None, None, None
    exit_ip, exit_country = parse_trace(out)
    m = re.search(r"^time_connect=([0-9]+(?:\.[0-9]+)?)$", out, re.MULTILINE)
    seconds = float(m.group(1)) if m else 0.0
    return exit_ip, exit_country, max(1, round(seconds * 1000)) if seconds > 0 else None


def record_tunnel_probe(
    cache: dict[str, dict],
    pid: str,
    ok: bool,
    now: float,
    *,
    immediate: bool = False,
) -> None:
    """Update cached tunnel reachability, tolerating one transient blip for live tunnels."""
    if ok:
        cache[pid] = {"ok": True, "at": now, "fails": 0}
        return
    prev = cache.get(pid)
    fails = (int(prev.get("fails", 0)) if prev else 0) + 1
    was_ok = bool(prev and prev.get("ok"))
    still_ok = (not immediate) and was_ok and fails < TUNNEL_FAIL_TOLERANCE
    cache[pid] = {"ok": still_ok, "at": now, "fails": fails}


def tunnel_reachable(cache: dict[str, dict], pid: str) -> bool | None:
    """Return cached reachability for `pid`, or None when not yet probed."""
    entry = cache.get(pid)
    return bool(entry["ok"]) if entry is not None else None


def probe_tunnels(
    profiles: list[dict],
    cache: dict[str, dict],
    host_ip: str | None,
    sh_fn,
    now: float,
    lock,
) -> None:
    """Probe due WireGuard interfaces through trace_through and record whether they pass traffic."""
    active_ids = {p["id"] for p in profiles}
    with lock:
        for stale in set(cache) - active_ids:
            del cache[stale]
        due = [
            dict(p)
            for p in profiles
            if p["id"] not in cache
            or not cache[p["id"]].get("ok")
            or int(cache[p["id"]].get("fails", 0)) > 0
            or (now - float(cache[p["id"]].get("at", 0.0))) >= TUNNEL_PROBE_INTERVAL
        ]
    if not due:
        return

    outcomes: dict[str, bool] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futs = {pool.submit(trace_through, sh_fn, p["iface"], 4): p["id"] for p in due}
        for fut, pid in futs.items():
            try:
                exit_ip, _exit_country, _latency = fut.result()
                outcomes[pid] = bool(exit_ip) and (not host_ip or exit_ip != host_ip)
            except Exception:
                outcomes[pid] = False

    with lock:
        for pid, ok in outcomes.items():
            record_tunnel_probe(cache, pid, ok, now)
