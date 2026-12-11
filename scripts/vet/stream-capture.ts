export type StreamCaptureResult =
	| { readonly ok: true; readonly text: string }
	| { readonly ok: false; readonly text: string; readonly error: unknown };

export type StreamCapture = {
	readonly wait: (timeoutMs: number | null) => Promise<StreamCaptureResult>;
};

export function startStreamCapture(
	stream: ReadableStream<Uint8Array> | number | null | undefined,
): StreamCapture {
	if (stream == null || typeof stream === "number") {
		return { wait: async () => ({ ok: true, text: "" }) };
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
					reader.cancel().catch(() => undefined);
					resolve({ ok: true, text: parts.join("") });
				}, timeoutMs);
				finished
					.then((result) => {
						if (settled) return;
						settled = true;
						clearTimeout(timer);
						resolve(result);
					})
					.catch(() => undefined);
			});
		},
	};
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
}): Promise<StreamCaptureResult> {
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			parts.push(decoder.decode(value, { stream: true }));
		}
		const tail = decoder.decode();
		if (tail.length > 0) parts.push(tail);
		return { ok: true, text: parts.join("") };
	} catch (error) {
		return { ok: false, text: parts.join(""), error };
	}
}
