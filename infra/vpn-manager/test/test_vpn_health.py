#!/usr/bin/env python3
"""Tests for infra/vpn-manager/rakazo_vpn_health.py."""

import os
import sys
import threading
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import rakazo_vpn_health as health  # noqa: E402


def fake_sh_ok(ip: str, country: str):
    def _sh(args, timeout=8):
        if args[0] == "curl":
            return 0, f"ip={ip}\nloc={country}\n\ntime_connect=0.040\n", ""
        return 1, "", "unexpected"

    return _sh


def fake_sh_fail(args, timeout=8):
    return 28, "", "timed out"


class TunnelHealthTests(unittest.TestCase):
    def setUp(self):
        self.cache = {}
        self.lock = threading.RLock()
        self.profiles = [{"id": "wg-br-11", "iface": "wgrk_br11"}]

    def test_first_probe_failure_marks_tunnel_down_immediately(self):
        health.probe_tunnels(
            self.profiles,
            self.cache,
            "198.51.100.1",
            fake_sh_fail,
            100.0,
            self.lock,
        )
        self.assertIs(health.tunnel_reachable(self.cache, "wg-br-11"), False)

    def test_live_tunnel_tolerates_one_blip_then_marks_down_and_recovers(self):
        health.probe_tunnels(
            self.profiles,
            self.cache,
            "198.51.100.1",
            fake_sh_ok("203.0.113.99", "BR"),
            100.0,
            self.lock,
        )
        self.assertIs(health.tunnel_reachable(self.cache, "wg-br-11"), True)

        # Within probe interval: cached healthy result is reused without re-probing.
        calls = []

        def tracking_sh(args, timeout=8):
            calls.append(args)
            return fake_sh_fail(args, timeout=timeout)

        health.probe_tunnels(
            self.profiles,
            self.cache,
            "198.51.100.1",
            tracking_sh,
            110.0,
            self.lock,
        )
        self.assertEqual(calls, [])

        # First failure after interval keeps ok=True; second failure marks ok=False.
        health.probe_tunnels(
            self.profiles,
            self.cache,
            "198.51.100.1",
            fake_sh_fail,
            135.0,
            self.lock,
        )
        self.assertIs(health.tunnel_reachable(self.cache, "wg-br-11"), True)

        health.probe_tunnels(
            self.profiles,
            self.cache,
            "198.51.100.1",
            fake_sh_fail,
            147.0,
            self.lock,
        )
        self.assertIs(health.tunnel_reachable(self.cache, "wg-br-11"), False)

        # Unhealthy tunnel probes again on next tick and recovers immediately on success.
        health.probe_tunnels(
            self.profiles,
            self.cache,
            "198.51.100.1",
            fake_sh_ok("203.0.113.99", "BR"),
            159.0,
            self.lock,
        )
        self.assertIs(health.tunnel_reachable(self.cache, "wg-br-11"), True)

    def test_host_ip_leak_is_treated_as_unreachable(self):
        health.probe_tunnels(
            self.profiles,
            self.cache,
            "198.51.100.1",
            fake_sh_ok("198.51.100.1", "US"),
            100.0,
            self.lock,
        )
        self.assertIs(health.tunnel_reachable(self.cache, "wg-br-11"), False)

    def test_immediate_record_flips_live_tunnel_down_at_once(self):
        health.record_tunnel_probe(self.cache, "wg-br-11", True, 100.0)
        health.record_tunnel_probe(self.cache, "wg-br-11", False, 105.0, immediate=True)
        self.assertIs(health.tunnel_reachable(self.cache, "wg-br-11"), False)


if __name__ == "__main__":
    unittest.main(verbosity=2)
