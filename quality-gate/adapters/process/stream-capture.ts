export type StreamCaptureResult =
	| { readonly ok: true; readonly text: string }
	| { readonly ok: false; readonly text: string; readonly error: unknown };

export type StreamCapture = {
	readonly wait: (timeoutMs: number | null) => Promise<StreamCaptureResult>;
};

export function startStreamCapture(stream: ReadableStream<Uint8Array> | number | null | undefined) {
	if (stream == null || typeof stream === "number") {
		return { wait: async () => ({ ok: true, text: "" }) } satisfies StreamCapture;
	}

	const parts: string[] = [];
	const decoder = new TextDecoder();
	const reader = stream.getReader();
	const finished = drainReader({ reader, decoder, parts });

	return {
		wait: async (timeoutMs) => {
			if (timeoutMs === null) return finished;

			return new Promise((resolve) => {
				let settled = false;

				const timer = setTimeout(() => {
					if (settled) return;

					settled = true;

					reader.cancel().then(
						() => resolve({ ok: true, text: parts.join("") }),
						(error: unknown) => resolve({ ok: false, text: parts.join(""), error }),
					);
				}, timeoutMs);

				finished.then(
					(result) => {
						if (settled) return;

						settled = true;

						clearTimeout(timer);

						resolve(result);
					},
					(error: unknown) => {
						if (settled) return;

						settled = true;

						clearTimeout(timer);

						resolve({ ok: false, text: parts.join(""), error });
					},
				);
			});
		},
	} satisfies StreamCapture;
}

type ByteReader = {
	readonly read: () => Promise<{
		readonly done: boolean;
		readonly value?: Uint8Array;
	}>;
	readonly cancel: () => Promise<void>;
};

async function drainReader({
	reader,
	decoder,
	parts,
}: {
	readonly reader: ByteReader;
	readonly decoder: TextDecoder;
	readonly parts: string[];
}) {
	try {
		while (true) {
			const { done, value } = await reader.read();

			if (done) break;

			parts.push(decoder.decode(value, { stream: true }));
		}

		const tail = decoder.decode();

		if (tail.length > 0) parts.push(tail);

		return { ok: true, text: parts.join("") } satisfies StreamCaptureResult;
	} catch (error) {
		return { ok: false, text: parts.join(""), error } satisfies StreamCaptureResult;
	}
}

export function readStreamCapture<T>(value: T) {
	const view = value as {
		readonly wait: T extends { wait?: infer V } ? V : never;
	};

	return [view.wait] as [typeof view.wait];
}

export function readStreamCaptureResultU0<T>(value: T) {
	const view = value as {
		readonly ok: T extends { ok?: infer V } ? V : never;
		readonly text: T extends { text?: infer V } ? V : never;
	};

	return [view.ok, view.text] as [typeof view.ok, typeof view.text];
}

export function readStreamCaptureResultU1<T>(value: T) {
	const view = value as {
		readonly error: T extends { error?: infer V } ? V : never;
	};

	return [view.error] as [typeof view.error];
}
