/** Copy originals under a collision-safe backup tree before any write. */

import { relative, resolve } from "node:path";
import { BACKUP_DIR } from "../plan/constants.ts";

export async function backUp(root: string, path: string): Promise<string> {
	const source = Bun.file(resolve(root, path));
	const base = resolve(root, BACKUP_DIR, "backup", path);
	let target = base;
	let suffix = 1;
	while (await Bun.file(target).exists()) {
		target = `${base}.${suffix}`;
		suffix += 1;
	}
	await Bun.write(target, await source.arrayBuffer());
	return relative(root, target).replaceAll("\\", "/");
}
