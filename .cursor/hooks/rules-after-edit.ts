import { makeLintRunner, runHook } from "../../lint/rules-after-edit.ts";
import type { HookInput } from "../../lint/rules-after-edit.ts";

const payload = JSON.parse(await Bun.stdin.text()) as HookInput;

process.stdout.write(runHook(payload, makeLintRunner(Bun.spawnSync), process.cwd()));
