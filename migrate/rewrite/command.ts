import { V2_COMMAND } from "../plan/pack.ts";
import { WRAPPER_PATH } from "../plan/paths.ts";
import { shellQuote } from "../shell-quote.ts";
import type { Command } from "../scan/usage.ts";

/** Explicit lists become arguments; generated lists become a wrapper invocation. */
export function replacement(command: Command) {
	const files = command.files.map(shellQuote);

	if (command.filesFrom !== null)
		return ["bun", WRAPPER_PATH, shellQuote(command.filesFrom), ...files].join(" ");

	return [V2_COMMAND, ...files].join(" ");
}

export const WRAPPER_SOURCE = `#!/usr/bin/env bun
/** Pass an explicit old gate file list to the v2 rule pack, tests included. */
const list = process.argv[2];
if (list === undefined) {
\tprocess.stderr.write("usage: bun ${WRAPPER_PATH} <files-list>\\n");
\tprocess.exit(2);
}
const files = [
\t...(await Bun.file(list).text()).split(/\\r?\\n/).filter((line) => line.length > 0),
\t...process.argv.slice(3),
];
const run = Bun.spawnSync(
\t["bun", "lint", "--no-script", "--deny-warnings", ...files],
\t{ stdout: "inherit", stderr: "inherit" },
);
process.exit(run.success ? 0 : 1);
`;
