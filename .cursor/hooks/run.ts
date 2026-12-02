import { spawn } from "node:child_process";
import { join } from "node:path";

const name = process.argv[2];
if (!name) process.exit(2);

const win = process.platform === "win32";
const script = join(import.meta.dir, win ? `${name}.ps1` : `${name}.sh`);
const child = win
	? spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script], {
			stdio: "inherit",
		})
	: spawn("bash", [script], { stdio: "inherit" });

child.on("exit", (code) => {
	process.exit(code ?? 1);
});
child.on("error", () => {
	process.exit(1);
});
