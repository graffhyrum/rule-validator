const METRICS_PATH = ".vet-metrics.jsonl";

export type MetricRecord =
	| {
			readonly hook: "pre-commit";
			readonly timestamp: string;
			readonly durationMs: number;
			readonly fileCount: number;
			readonly exitCode: number;
			readonly failedStep: string | null;
	  }
	| {
			readonly hook: "pre-push" | "pre-merge-commit";
			readonly timestamp: string;
			readonly durationMs: number;
			readonly exitCode: number;
	  };

export async function appendMetric(record: MetricRecord) {
	const line = `${JSON.stringify(record)}\n`;
	const file = Bun.file(METRICS_PATH);

	const previous = (await file.exists()) ? await file.text() : "";

	await Bun.write(METRICS_PATH, `${previous}${line}`);
}
