#!/usr/bin/env bash
# Timing + peak-RSS comparison of baseline vs oxlint equivalent rules.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
RESULTS=benchmark/results
mkdir -p "$RESULTS"

if [[ ! -f benchmark/corpus/files.txt ]]; then
	echo "missing corpus: run 'bun benchmark/generate-corpus.ts' first" >&2
	exit 1
fi

WARMUP="${WARMUP:-3}"
RUNS="${RUNS:-20}"
NAMES=(baseline oxlint oxlint-type-aware bun-lint)

echo "== timing (hyperfine: warmup=$WARMUP runs=$RUNS) =="
hyperfine --ignore-failure --warmup "$WARMUP" --runs "$RUNS" \
	--export-json "$RESULTS/timing.json" \
	"bash benchmark/run-baseline.sh >/dev/null 2>&1" \
	"bash benchmark/run-oxlint.sh >/dev/null 2>&1" \
	"bash benchmark/run-oxlint-type-aware.sh >/dev/null 2>&1" \
	"bash benchmark/run-bun-lint.sh >/dev/null 2>&1"

echo "== peak RSS (/usr/bin/time -v, 3 runs each) =="
for name in "${NAMES[@]}"; do
	for i in 1 2 3; do
		/usr/bin/time -v -o "$RESULTS/mem-${name}-${i}.txt" \
			bash "benchmark/run-${name}.sh" >/dev/null 2>&1 || true
	done
done

{
	printf '{\n'
	for idx in "${!NAMES[@]}"; do
		name="${NAMES[$idx]}"
		values=()
		for i in 1 2 3; do
			kb="$(awk '/Maximum resident set size \(kbytes\)/ {print $NF}' "$RESULTS/mem-${name}-${i}.txt")"
			values+=("${kb:-0}")
		done
		mapfile -t sorted < <(printf '%s\n' "${values[@]}" | sort -n)
		median="${sorted[1]}"
		printf '  "%s": { "runs_kb": [%s, %s, %s], "median_kb": %s }%s\n' \
			"$name" "${values[0]}" "${values[1]}" "${values[2]}" "$median" \
			"$([[ $idx -eq $(( ${#NAMES[@]} - 1 )) ]] && echo '' || echo ',')"
	done
	printf '}\n'
} > "$RESULTS/memory.json"

echo "== LoC =="
bash benchmark/loc.sh | tee "$RESULTS/loc.txt"

echo "== parity (report only; does not fail the run) =="
bun benchmark/compare.ts --no-fail | tee "$RESULTS/parity.txt"

echo "results in $RESULTS/"
