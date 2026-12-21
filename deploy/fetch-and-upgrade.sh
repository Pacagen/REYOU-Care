# Runs on the EC2 host through SSM Run Command (AWS-RunShellScript).
# The CI workflow prepends SHA=, HASH=, SRC= and REGION= lines before sending it.
# Downloads the release bundle with the instance role, verifies it and hands off to upgrade.sh.
set -eu
: "${SHA:?}" "${HASH:?}" "${SRC:?}" "${REGION:?}"

if [ ! -f /etc/reyou-care/pilot.conf ]; then
  echo 'Not bootstrapped: run pilot.sh install first (see DEPLOY.md). No changes made.' >&2
  exit 1
fi

REL="/opt/reyou-care/releases/$SHA"
install -d -m 0755 /opt/reyou-care/releases
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT

aws s3 cp "$SRC" "$TMP" --region "$REGION" --only-show-errors
echo "$HASH  $TMP" | sha256sum -c --quiet -

rm -rf "$REL"
install -d -m 0755 "$REL"
tar -xzf "$TMP" -C "$REL"

bash "$REL/deploy/upgrade.sh" "$SHA" "$REL"
