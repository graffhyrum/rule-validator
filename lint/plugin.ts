import type { Plugin } from "./oxlint-types.d.ts";
import { advancedRules } from "./rules/advanced.ts";
import { coreRules } from "./rules/core.ts";

const plugin = {
	meta: { name: "rv", version: "2.0.0" },
	rules: { ...coreRules, ...advancedRules },
} satisfies Plugin;

export type RuleName = keyof typeof plugin.rules;

export default plugin;
