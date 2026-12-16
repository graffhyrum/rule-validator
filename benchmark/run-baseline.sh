#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
exec bun run src/cli/cli.ts --json --files-from benchmark/corpus/files.txt
