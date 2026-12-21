#!/usr/bin/env bash
# Run as the existing cache owner on Ubuntu. Use a reviewed checkout or
# supply a full GitHub commit ID to download just the engine over HTTPS.
set -euo pipefail
umask 077
root="$HOME/.local/share/p2w-ebay-cache"
release=$(readlink -e "$root/current") || { echo 'Cannot find the active cache release for this user.' >&2; exit 1; }
engine="$release/ebay-sales-cache.php"
[[ "$release" == "$root/"* && -f "$engine" && ! -L "$engine" && -O "$engine" && -s "$root/private/token" ]] ||
  { echo 'Check the cache account and release layout.' >&2; exit 1; }
exec 9>"$root/private/upgrade.lock"
flock -n 9 || { echo 'Another update is in progress.' >&2; exit 1; }
tmp=$(mktemp "$release/.engine.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
if [[ $# == 0 ]]; then
  cp "$(dirname "$0")/../../trade-in/ebay-sales-cache.php" "$tmp"
else
  [[ $# == 1 && "$1" =~ ^[a-f0-9]{40}$ ]] || { echo 'Expected one full commit ID.' >&2; exit 1; }
  curl -qfsS --proto '=https' --max-time 25 "https://raw.githubusercontent.com/cmclark00/p2w/$1/trade-in/ebay-sales-cache.php" -o "$tmp"
fi
grep -q '^function ebay_item_cache_request(' "$tmp" || { echo 'Missing item cache support.' >&2; exit 1; }
# This library only defines functions and constants. Load it with the service's PHP runtime.
"$root/bin/frankenphp" php-cli "$tmp"
probe() {
  # The authorization header stays out of arguments, output and shell history.
  local token
  token=$(<"$root/private/token")
  [[ "$token" =~ ^[0-9a-f]{64}$ ]] || return 1
  printf 'Authorization: Bearer %s\n' "$token" |
    curl -qfsS --noproxy '*' --max-time 5 -H @- "http://127.0.0.1:8787/cache?$1"
}
probe 'id=0&query=cache-check&condition=loose' >/dev/null ||
  { echo 'The existing cache is unavailable. Nothing changed.' >&2; exit 1; }
backup=$(mktemp "$root/private/previous-engine.XXXXXXXX")
cp "$engine" "$backup"
mv -T "$tmp" "$engine"
for attempt in {1..6}; do
  if probe 'id=0&query=cache-check&condition=loose' | grep -q '"itemCache":true' &&
     probe 'item=100000000000&date=2020-01-01&price=100' | grep -q '"item":'; then
    echo "Shared searches and originals are available. Backup: $backup"
    exit 0
  fi
  sleep 1
done
cp "$backup" "$tmp"
mv -T "$tmp" "$engine"
echo 'Cache checks failed. The previous PHP file was restored.' >&2
exit 1
