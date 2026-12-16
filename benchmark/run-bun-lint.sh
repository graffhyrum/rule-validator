#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mapfile -t FILES < benchmark/corpus/files.txt
exec bun lint --no-script --type-aware --config lint/.oxlintrc.json --format json "${FILES[@]}"
