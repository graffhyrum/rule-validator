export function defaultNowNs() {
	return Bun.nanoseconds();
}

export function elapsedMs(startNs: number, endNs?: number) {
	return nsToMs((endNs ?? Bun.nanoseconds()) - startNs);
}

export function nsToMs(ns: number) {
	return Number.isFinite(ns) && ns > 0 ? ns / 1_000_000 : 0;
}
