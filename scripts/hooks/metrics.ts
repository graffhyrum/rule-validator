const METRICS_PATH = ".vet-metrics.jsonl";

export async function appendMetric(record: Record<string, unknown>): Promise<void> {
	const line = `${JSON.stringify(record)}\n`;
	const file = Bun.file(METRICS_PATH);
	const previous = (await file.exists()) ? await file.text() : "";
	await Bun.write(METRICS_PATH, `${previous}${line}`);
}
