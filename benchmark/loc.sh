#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

rule_loc() {
	find src/rules src/support/rules -type f -name '*.ts' \
		! -name '*.test.ts' ! -path '*/__fixtures__/*' ! -name 'test-helpers.ts' \
		| sort | xargs wc -l | tail -1 | awk '{print $1}'
}
engine_loc() {
	find src/scan src/typescript src/support src/file-contract src/cli src/doctor \
		-type f -name '*.ts' ! -name '*.test.ts' ! -path '*/rules/*' \
		| sort | xargs wc -l | tail -1 | awk '{print $1}'
}
oxlint_loc() {
	wc -l lint/plugin.mjs lint/.oxlintrc.json \
		| tail -1 | awk '{print $1}'
}
harness_loc() {
	wc -l benchmark/generate-corpus.ts benchmark/compare.ts benchmark/report.ts \
		benchmark/run-baseline.sh benchmark/run-oxlint.sh benchmark/run-oxlint-type-aware.sh benchmark/run-bun-lint.sh \
		benchmark/measure.sh benchmark/loc.sh | tail -1 | awk '{print $1}'
}

printf 'baseline rule implementations (non-test): %s\n' "$(rule_loc)"
printf 'baseline engine + suite glue (non-test):  %s\n' "$(engine_loc)"
printf 'oxlint plugin + config:                   %s\n' "$(oxlint_loc)"
printf 'benchmark harness (informational):        %s\n' "$(harness_loc)"
