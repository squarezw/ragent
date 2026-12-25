#!/usr/bin/env bash
# Compare quick-start SQL with the fetched backend dev branch. No network or DB writes.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
service=${RAGENT_SERVICE_DIR:-"$root/../ragent-service"}
dest=docs/assets/quickStart
cd "$root"
mode=${1:---check}
case "$mode" in
  --check|--write) ;;
  *) echo "Usage: $0 [--check|--write]" >&2; exit 2 ;;
esac
ref=$(git -C "$service" rev-parse --verify 'refs/remotes/origin/dev^{commit}')
tmp=$(mktemp -d)
trap 'rm -f "$tmp/schema.sql" "$tmp/seed.sql"; rmdir "$tmp"' EXIT
files=(schema.sql seed.sql)
for file in "${files[@]}"; do
  git -C "$service" show "$ref:docker/db/$file" > "$tmp/$file"
  test -s "$tmp/$file"
done
echo "ragent-service origin/dev @ $ref"
if [[ "$mode" == --write ]]; then
  if [[ -n $(git status --porcelain -- "$dest/schema.sql" "$dest/seed.sql") ]]; then
    echo "Local SQL changes detected. Review them before syncing." >&2
    exit 1
  fi
  cp "$tmp/schema.sql" "$tmp/seed.sql" "$dest/"
fi
result=0
for file in "${files[@]}"; do
  if cmp -s "$tmp/$file" "$dest/$file"; then
    echo "$file OK"
  else
    echo "$file differs" >&2
    result=1
  fi
done
exit "$result"
