#!/bin/sh
set -eu
dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
code=${CODE_BIN:-code}
fixture=$(mktemp -d)
settings=$(mktemp -d)
result=$(mktemp)
trap 'rm -rf "$fixture" "$settings"; rm -f "$result"' EXIT
export WTR_SMOKE_RESULT="$result"
export WTR_SMOKE_NODE
WTR_SMOKE_NODE=$(command -v node)
"$code" --wait --user-data-dir "$settings" --extensions-dir "$settings/extensions" \
  --disable-workspace-trust --disable-telemetry --skip-welcome --skip-release-notes \
  --extensionDevelopmentPath="$(dirname -- "$dir")" --extensionTestsPath="$dir/vscode-smoke.cjs" "$fixture"
test -s "$result"
cat "$result"
