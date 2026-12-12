#!/usr/bin/env bash
set -euo pipefail

if [[ "${RUNNER_ENVIRONMENT:-}" != self-hosted ]]; then
  exec "$@"
fi

# Runner services on one host share its network. Hold a port pair until the test command exits.
lock_dir="/tmp/bondbot-e2e-ports-$(id -u)"
(umask 077; mkdir -p "$lock_dir")
for ((api_port = 20000; api_port < 20128; api_port += 2)); do
  web_port=$((api_port + 1))
  exec 9>"$lock_dir/$api_port.lock"
  if flock -n 9; then
    listeners=$(ss -Hltn "sport = :$api_port or sport = :$web_port")
    if [[ -z "$listeners" ]]; then
      export API_PORT="$api_port" WEB_PORT="$web_port"
      exec "$@"
    fi
  fi
done

echo "No free API and web port pair for Playwright on this runner" >&2
exit 1
