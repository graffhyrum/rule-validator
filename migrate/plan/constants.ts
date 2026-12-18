/** Paths a consumer sees after installing the rule pack. */

export const HOOK_PATH = "node_modules/@graffhyrum/rule-validator/lint/rules-after-edit.ts";
export const WRAPPER_PATH = "scripts/rule-validator-gate.ts";
export const BACKUP_DIR = ".rule-validator-migrate";

export const PACK_JSON = "./node_modules/@graffhyrum/rule-validator/lint/.oxlintrc.json";
export const PACK_JSONC = "./node_modules/@graffhyrum/rule-validator/lint/jsonc/.oxlintrc.jsonc";
export const PACK_TS_SPECIFIER = "@graffhyrum/rule-validator/lint/config.mjs";
export const RULE_VALIDATOR_CONFIG = "ruleValidatorConfig";

export const V2_COMMAND = "bun lint --no-script --deny-warnings";

export const LEGACY_CONFIG = "rule-validator.config.json";
export const LEGACY_BASELINES = [
	".quality/rule-validator-baseline.json",
	"rule-validator-baseline.json",
	".rule-validator-baseline.json",
] as const;
