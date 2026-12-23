export type ReporterMode = "quiet" | "tty" | "stream";

export type WritableTarget = {
	readonly write: (chunk: string) => unknown;
	readonly isTTY?: boolean;
	readonly columns?: number;
	readonly rows?: number;
};

export function resolveDisplayMode(input: {
	readonly requested?: ReporterMode | "auto";
	readonly stream: WritableTarget;
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly stepCount: number;
}) {
	if (input.requested !== undefined && input.requested !== "auto") {
		return input.requested;
	}

	if (input.stream.isTTY !== true) return "stream";

	if (Boolean(input.env.CI) || input.env.TERM === "dumb") return "stream";

	if (input.stream.rows !== undefined && input.stream.rows < input.stepCount + 3) {
		return "stream";
	}

	return "tty";
}
