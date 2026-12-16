#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mapfile -t FILES < benchmark/corpus/files.txt
exec bunx oxlint -c lint/.oxlintrc.json --type-aware --format json "${FILES[@]}"
