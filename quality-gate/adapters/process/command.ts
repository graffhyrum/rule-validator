import { delimiter, join } from "node:path";

export async function runHookCommand(
	argv: readonly string[],
	options?: { readonly env?: Readonly<Record<string, string | undefined>> },
) {
	const proc = spawn(argv, {
		stdout: "inherit",
		stderr: "inherit",
		stdin: "inherit",
		env: options?.env,
	});

	return proc.exited;
}

export function spawn<
	const In extends Bun.Spawn.Writable = "ignore",
	const Out extends Bun.Spawn.Readable = "pipe",
	const Err extends Bun.Spawn.Readable = "inherit",
>(
	argv: readonly string[],
	options?: {
		readonly env?: Readonly<Record<string, string | undefined>>;
		readonly stdout?: Out;
		readonly stderr?: Err;
		readonly stdin?: In;
		readonly detached?: boolean;
	},
) {
	return Bun.spawn([...argv], { ...options, env: spawnEnv(options?.env) });
}

export function spawnEnv(overrides?: Readonly<Record<string, string | undefined>>) {
	const merged: Record<string, string | undefined> = {
		...process.env,
		...overrides,
	};

	if (overrides?.PATH === undefined) {
		const localBin = join(process.cwd(), "node_modules", ".bin");
		const currentPath = merged.PATH ?? "";

		if (!currentPath.split(delimiter).includes(localBin)) {
			merged.PATH = currentPath.length > 0 ? `${localBin}${delimiter}${currentPath}` : localBin;
		}
	}

	return merged;
}
