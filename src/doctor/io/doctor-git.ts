import path from "node:path";

export async function discoverGit(cwd: string): Promise<{
	gitSha: string | null;
	repoRoot: string | null;
}> {
	const gitSha = await gitOutput(["rev-parse", "HEAD"], cwd);
	const root = await gitOutput(["rev-parse", "--show-toplevel"], cwd);
	return { gitSha, repoRoot: root ? path.resolve(root) : null };
}
async function gitOutput(args: string[], cwd: string): Promise<string | null> {
	try {
		const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
		const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
		return code === 0 ? out.trim() || null : null;
	} catch {
		return null;
	}
}
