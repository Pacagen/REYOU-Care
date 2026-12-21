#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
fail(){ echo "$*" >&2; exit 1; }
case "${1:-}" in
  test) npm ci --ignore-scripts; npm run check; npm test; node smoke.mjs; exit ;;
  check|install) ;;
  *) fail 'Use bash pilot.sh test, check or install' ;;
esac
for cmd in docker systemctl mountpoint aws python3 curl install; do
  command -v "$cmd" >/dev/null || fail "Missing $cmd"
done
test -x /usr/bin/docker && test -x /usr/bin/python3 || fail 'Check systemd executable paths'
docker info >/dev/null
mountpoint -q /srv/reyou-care || fail 'Dedicated data mount missing'
test "$(stat -c '%u:%g:%a' /srv/reyou-care)" = 1000:1000:700 || fail 'Check data mount ownership and permissions'
test -z "$(find /srv/reyou-care -mindepth 1 -maxdepth 1 ! -name lost+found -print -quit)" || fail 'Existing data. Use an upgrade plan.'
for path in /etc/systemd/system/reyou-care.service /opt/reyou-care/aws-start.py /etc/reyou-care/pilot.conf; do
  test ! -e "$path" || fail "Already installed: $path"
done
if docker image inspect reyou-care:pilot >/dev/null 2>&1 || docker container inspect reyou-care >/dev/null 2>&1; then fail 'Existing deployment detected'; fi
python3 - <<'PY'
import socket
with socket.socket() as s:
    s.bind(('127.0.0.1',8080))
PY
echo 'Local host checks passed. Verify EBS encryption, IAM, network routes and secret separately.'
if [ "$1" = check ]; then exit; fi
test "$(id -u)" = 0 || fail 'Run install as administrator'
[[ ${AWS_REGION:-} =~ ^[a-z0-9-]+$ ]] || fail 'Set AWS_REGION'
[[ ${CARE_SECRET_ARN:-} =~ ^arn:aws[a-z-]*:secretsmanager:${AWS_REGION}:[0-9]{12}:secret:[a-zA-Z0-9/_.+=@-]+$ ]] || fail 'Provide a matching secret ARN'
docker build -t reyou-care:pilot .
install -d /opt/reyou-care /etc/reyou-care
install -m 0644 aws-start.py /opt/reyou-care/
install -m 0644 reyou-care.service /etc/systemd/system/
umask 077
printf '%s\n' "AWS_REGION=$AWS_REGION" "CARE_SECRET_ARN=$CARE_SECRET_ARN" INBOX_ID=22164 MODE=dry KILL_SWITCH=on NATIVE_AI_EXCLUDED=no > /etc/reyou-care/pilot.conf
systemctl daemon-reload
systemctl enable --now reyou-care
url=http://127.0.0.1:8080
for i in {1..30}; do
  if curl -fs "$url/health" >/dev/null; then
    test "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$url/webhook")" = 503 || fail 'Unexpected intake response'
    test "$(curl -s -o /dev/null -w '%{http_code}' "$url/review")" = 404 || fail 'Review should be disabled'
    echo 'Service running. Intake and review disabled.'
    exit
  fi
  sleep 2
done
fail 'Startup failed. Inspect systemctl status reyou-care before retrying.'
