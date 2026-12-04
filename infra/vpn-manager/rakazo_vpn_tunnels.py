"""Building a profile's WireGuard tunnel on the host, and taking it down again."""

from __future__ import annotations

import re
import tempfile

# The running manager, set by rakazo-vpn-manager.py before it serves anything.
manager = None


def cleanup_legacy_single_tunnel() -> None:
    # Tear down the old single-tunnel wgrk setup cleanly if present.
    while manager.sh([*manager.IPT, "-t", "mangle", "-D", "PREROUTING", "-i", "rakazo-c+", "-j", "MARK", "--set-mark", "0x7100"])[0] == 0:
        pass
    while manager.sh([*manager.IPT, "-t", "nat", "-D", "POSTROUTING", "-o", "wgrk", "-j", "MASQUERADE"])[0] == 0:
        pass
    while manager.sh([*manager.IPT, "-t", "mangle", "-D", "FORWARD", "-o", "wgrk", "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu"])[0] == 0:
        pass
    while manager.sh(["ip", "rule", "del", "fwmark", "0x7100", "lookup", "7100", "priority", manager.RULE_PRIO])[0] == 0:
        pass
    manager.sh(["ip", "route", "flush", "table", "7100"])
    manager.sh(["ip", "link", "del", "wgrk"])


def ensure_tunnel_up(profile: dict) -> None:
    iface = profile["iface"]
    conf = profile["path"]
    if not profile["addrV4"]:
        raise RuntimeError(f"Profile {profile['id']} missing IPv4 Address")

    rc, stripped, err = manager.sh(["wg-quick", "strip", conf])
    if rc != 0 or not stripped:
        raise RuntimeError(f"wg-quick strip failed for {conf}: {err}")
    stripped = manager.with_keepalive(stripped)

    try:
        configure_tunnel(profile, stripped)
    except Exception:
        # A half-built interface looks finished to retry_missing_tunnels, so it would never be
        # tried again. Without it the next pass starts over, and its table's blackhole route
        # keeps this VPN's traffic from leaving another way meanwhile.
        manager.sh(["ip", "link", "del", iface])
        raise


def configure_tunnel(profile: dict, stripped: str) -> None:
    iface = profile["iface"]
    table = str(profile["table"])
    mark = profile["markHex"]
    addr = profile["addrV4"]

    # Recreate cleanly if missing; if already present, update wg conf in place.
    rc_link, _, _ = manager.sh(["ip", "link", "show", "dev", iface])
    if rc_link != 0:
        rc, _, err = manager.sh(["ip", "link", "add", iface, "type", "wireguard"])
        if rc != 0:
            raise RuntimeError(f"ip link add {iface} failed: {err}")

    with tempfile.NamedTemporaryFile("w", encoding="utf-8", delete=True) as tf:
        tf.write(stripped + "\n")
        tf.flush()
        rc, _, err = manager.sh(["wg", "setconf", iface, tf.name])
    if rc != 0:
        raise RuntimeError(f"wg setconf {iface} failed: {err}")

    manager.sh(["ip", "addr", "flush", "dev", iface])
    # Only the address itself: a prefix from the file would add a route for that whole range to
    # the host's main table and pull other traffic (another computer's subnet) into this tunnel.
    addr = addr.split("/", 1)[0] + "/32"
    rc, _, err = manager.sh(["ip", "addr", "add", addr, "dev", iface])
    if rc != 0:
        raise RuntimeError(f"ip addr add {addr} dev {iface} failed: {err}")
    rc, _, err = manager.sh(["ip", "link", "set", iface, "mtu", "1420", "up"])
    if rc != 0:
        raise RuntimeError(f"ip link set {iface} up failed: {err}")
    manager.sh(["sysctl", "-qw", f"net.ipv4.conf.{iface}.rp_filter=2"])

    rc, _, err = manager.sh(["ip", "route", "replace", "blackhole", "default", "table", table, "metric", "4000"])
    if rc != 0:
        raise RuntimeError(f"ip route blackhole table {table} failed: {err}")
    rc, _, err = manager.sh(["ip", "route", "replace", "default", "dev", iface, "table", table])
    if rc != 0:
        raise RuntimeError(f"ip route default dev {iface} table {table} failed: {err}")
    # Any rule left for this mark or table (a profile removed, or numbers that moved after a
    # restart) would steer traffic into the wrong tunnel, so clear both before adding ours.
    clear_rules(mark, table)
    rc, _, err = manager.sh(["ip", "rule", "add", "fwmark", f"{mark}/0xffff", "lookup", table, "priority", manager.RULE_PRIO])
    if rc != 0:
        raise RuntimeError(f"ip rule add fwmark {mark} table {table} failed: {err}")

    if manager.sh([*manager.IPT, "-t", "nat", "-C", "POSTROUTING", "-o", iface, "-j", "MASQUERADE"])[0] != 0:
        rc, _, err = manager.sh([*manager.IPT, "-t", "nat", "-A", "POSTROUTING", "-o", iface, "-j", "MASQUERADE"])
        if rc != 0:
            raise RuntimeError(f"iptables MASQUERADE for {iface} failed: {err}")
    if manager.sh([*manager.IPT, "-t", "mangle", "-C", "FORWARD", "-o", iface, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu"])[0] != 0:
        rc, _, err = manager.sh([*manager.IPT, "-t", "mangle", "-A", "FORWARD", "-o", iface, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu"])
        if rc != 0:
            manager.log(f"TCPMSS clamp for {iface} failed: {err}")


def clear_rules(mark: str, table: str) -> None:
    for selector in (["fwmark", f"{mark}/0xffff"], ["lookup", table]):
        for _ in range(64):
            if manager.sh(["ip", "rule", "del", *selector, "priority", manager.RULE_PRIO])[0] != 0:
                break


def teardown_tunnel(profile: dict) -> None:
    """Undo ensure_tunnel_up for a profile that is being removed."""
    iface = profile["iface"]
    clear_rules(profile["markHex"], str(profile["table"]))
    manager.sh(["ip", "route", "flush", "table", str(profile["table"])])
    while manager.sh([*manager.IPT, "-t", "nat", "-D", "POSTROUTING", "-o", iface, "-j", "MASQUERADE"])[0] == 0:
        pass
    while manager.sh([*manager.IPT, "-t", "mangle", "-D", "FORWARD", "-o", iface, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu"])[0] == 0:
        pass
    manager.sh(["ip", "link", "del", iface])


def remove_orphan_tunnels() -> None:
    """Take down tunnels whose file is gone, so a removed VPN stops holding a connection."""
    rc, out, _ = manager.sh(["ip", "-o", "link", "show", "type", "wireguard"])
    if rc != 0:
        return
    known = {p["iface"] for p in manager.PROFILES.values()}
    for iface in set(re.findall(r"^\d+:\s+(wgrk_[0-9a-f]{6})[:@]", out, re.MULTILINE)) - known:
        while manager.sh([*manager.IPT, "-t", "nat", "-D", "POSTROUTING", "-o", iface, "-j", "MASQUERADE"])[0] == 0:
            pass
        while manager.sh([*manager.IPT, "-t", "mangle", "-D", "FORWARD", "-o", iface, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--clamp-mss-to-pmtu"])[0] == 0:
            pass
        manager.sh(["ip", "link", "del", iface])
        manager.log(f"removed leftover tunnel {iface}")
