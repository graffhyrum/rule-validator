import { CONFIG_PATH, V2_COMMAND, WRAPPER_PATH } from "../plan/constants.ts";
import type { Command } from "../scan/usage.ts";

/** Explicit lists become arguments; generated lists become a wrapper invocation. */
export function replacement(command: Command): string {
	if (command.filesFrom !== null) return `bun ${WRAPPER_PATH} ${command.filesFrom}`;
	return [V2_COMMAND, ...command.files].join(" ");
}

export const WRAPPER_SOURCE = `#!/usr/bin/env bun
/** Pass an explicit old gate file list to the v2 rule pack, tests included. */
const list = process.argv[2];
if (list === undefined) {
\tprocess.stderr.write("usage: bun ${WRAPPER_PATH} <files-list>\\n");
\tprocess.exit(2);
}
const files = (await Bun.file(list).text()).split(/\\r?\\n/).filter((line) => line.length > 0);
const run = Bun.spawnSync(
\t["bun", "lint", "--no-script", "--config", "${CONFIG_PATH}", "--deny-warnings", ...files],
\t{ stdout: "inherit", stderr: "inherit" },
);
process.exit(run.exitCode ?? 0);
`;
