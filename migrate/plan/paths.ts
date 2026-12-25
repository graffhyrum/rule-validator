/** Paths a consumer sees after installing the rule pack. */

export const HOOK_PATH = "node_modules/@graffhyrum/rule-validator/lint/rules-after-edit.ts";
export const WRAPPER_PATH = "scripts/rule-validator-gate.ts";
export const BACKUP_DIR = ".rule-validator-migrate";

export const LEGACY_CONFIG = "rule-validator.config.json";

export const LEGACY_BASELINES = [
	".quality/rule-validator-baseline.json",
	"rule-validator-baseline.json",
	".rule-validator-baseline.json",
] as const;
