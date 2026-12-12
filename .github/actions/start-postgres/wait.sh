#!/usr/bin/env bash
# Waits for the database the start-postgres action booted.
container="${CI_POSTGRES_CONTAINER:?set by the start-postgres action}"
for _ in $(seq 1 30); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d rakazo; then
    exit 0
  fi
  sleep 1
done
echo "Postgres did not become ready" >&2
docker logs "$container" >&2 || true
exit 1
