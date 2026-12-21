#!/usr/bin/env bash
# Upgrade an existing RE:YOU Care install in place (the counterpart to pilot.sh install).
# Never touches /etc/reyou-care/pilot.conf, /srv/reyou-care data or secrets.
# Usage: sudo bash deploy/upgrade.sh <git-sha> [release-dir]
set -euo pipefail
fail(){ echo "upgrade: $*" >&2; exit 1; }
log(){ echo "upgrade: $*"; }

SHA=${1:-}
[[ $SHA =~ ^[0-9a-f]{7,40}$ ]] || fail 'Usage: upgrade.sh <git-sha> [release-dir]'
REL=${2:-$(cd "$(dirname "$0")/.." && pwd)}
UNIT=/etc/systemd/system/reyou-care.service
START=/opt/reyou-care/aws-start.py
CONF=/etc/reyou-care/pilot.conf
URL=${HEALTH_URL:-http://127.0.0.1:8080}
KEEP=3

test "$(id -u)" = 0 || fail 'Run as administrator'
exec 9>/run/reyou-care-deploy.lock
flock -n 9 || fail 'Another deploy is running'

for path in "$UNIT" "$START" "$CONF"; do
  test -e "$path" || fail "Not bootstrapped: missing $path. Run pilot.sh install first."
done
mountpoint -q /srv/reyou-care || fail 'Dedicated data mount missing'
for f in Dockerfile aws-start.py reyou-care.service; do
  test -f "$REL/$f" || fail "Release is missing $f"
done

conf(){ sed -n "s/^$1=//p" "$CONF" | tail -n 1; }

# Same checks as pilot.sh install. The intake/review checks only apply while disabled.
verify(){
  local code
  for _ in $(seq 1 45); do
    if curl -fs "$URL/health" >/dev/null; then
      if [ "$(conf MODE)" = dry ] && [ "$(conf KILL_SWITCH)" = on ]; then
        code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL/webhook")
        [ "$code" = 503 ] || { echo "upgrade: POST /webhook returned $code, expected 503" >&2; return 1; }
        code=$(curl -s -o /dev/null -w '%{http_code}' "$URL/review")
        [ "$code" = 404 ] || { echo "upgrade: GET /review returned $code, expected 404" >&2; return 1; }
        log 'health 200, webhook 503, review 404'
      else
        log 'health 200 (intake/review checks skipped: not MODE=dry with KILL_SWITCH=on)'
      fi
      return 0
    fi
    sleep 2
  done
  echo 'upgrade: health check timed out' >&2
  return 1
}

# Build first. Tests run inside the build; a failure here leaves the live service untouched.
log "building reyou-care:$SHA"
docker build -t "reyou-care:$SHA" "$REL"

BACKUP=$(mktemp -d /opt/reyou-care/.backup.XXXXXX)
cp -p "$UNIT" "$START" "$BACKUP/"
HAD_PILOT=no
if docker image inspect reyou-care:pilot >/dev/null 2>&1; then
  docker tag reyou-care:pilot reyou-care:previous
  HAD_PILOT=yes
fi

activate(){
  docker tag "reyou-care:$SHA" reyou-care:pilot || return 1
  install -m 0644 "$REL/aws-start.py" "$START" || return 1
  if ! cmp -s "$REL/reyou-care.service" "$UNIT"; then
    install -m 0644 "$REL/reyou-care.service" "$UNIT" || return 1
    systemctl daemon-reload || return 1
  fi
  log 'restarting reyou-care'
  systemctl restart reyou-care || return 1
  verify
}

rollback(){
  log 'rolling back to the previous release'
  if [ "$HAD_PILOT" = yes ]; then docker tag reyou-care:previous reyou-care:pilot; fi
  install -m 0644 "$BACKUP/aws-start.py" "$START"
  install -m 0644 "$BACKUP/reyou-care.service" "$UNIT"
  systemctl daemon-reload
  systemctl restart reyou-care || true
  if verify; then
    log 'rollback healthy'
  else
    echo 'upgrade: ROLLBACK UNHEALTHY. Inspect systemctl status reyou-care and journalctl -u reyou-care.' >&2
  fi
}

if ! activate; then
  rollback
  fail "deploy of $SHA failed; previous release restored (backup kept in $BACKUP)"
fi

echo "$SHA" > /opt/reyou-care/CURRENT
rm -rf "$BACKUP"
log "deployed $SHA"

# Keep the newest $KEEP release folders and sha-tagged images. pilot/previous tags are left alone.
find /opt/reyou-care/releases -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' \
  | sort -rn | tail -n +$((KEEP + 1)) | cut -d' ' -f2- | xargs -r rm -rf
docker image ls reyou-care --format '{{.Tag}}' \
  | grep -E '^[0-9a-f]{7,40}$' | grep -vx "$SHA" | tail -n +"$KEEP" \
  | xargs -r -I{} docker image rm "reyou-care:{}" >/dev/null 2>&1 || true
