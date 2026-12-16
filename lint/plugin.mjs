import { advancedRules } from "./rules-advanced.mjs";
import { coreRules } from "./rules-core.mjs";

export default {
	meta: { name: "rv", version: "2.0.0" },
	rules: { ...coreRules, ...advancedRules },
};
