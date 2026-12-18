import { relative, resolve } from "node:path";

/** Normalize a diagnostic filename to a manifest-relative POSIX path. */
export function manifestPath(root: string, filename: string): string {
	const path = filename.startsWith("file://") ? new URL(filename).pathname : filename;
	const local = relative(root, resolve(root, path)).replaceAll("\\", "/");
	return local.startsWith("..") ? filename : local;
}
