import { advancedRules } from "./internal/rules/rules-advanced.mjs";
import { coreRules } from "./internal/rules/rules-core.mjs";

export default {
	meta: { name: "rv", version: "2.0.0" },
	rules: { ...coreRules, ...advancedRules },
};
