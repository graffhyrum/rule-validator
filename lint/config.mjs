/** @type {import("oxlint").OxlintConfig} */
export const ruleValidatorConfig = {
	ignorePatterns: ["benchmark/corpus/**", "benchmark/results/**"],
	jsPlugins: [{ name: "rv", specifier: "@graffhyrum/rule-validator/lint/plugin.ts" }],
	plugins: ["typescript"],
	rules: {
		"typescript/no-non-null-assertion": "error",
		"rv/no-wait-for-timeout": "error",
		"rv/template-literals-only": "error",
		"rv/no-static-classes": "error",
		"rv/no-expect-typeof-tobe": "error",
		"rv/no-to-be-instance-of": "error",
		"rv/no-unknown-as-cast": "error",
		"rv/no-raw-response-in-elysia": "error",
		"rv/no-raw-locator-in-spec": "error",
		"rv/arktype-schema-strings": "error",
		"rv/type-predicate-name": "error",
		"rv/prefer-bun-file-io": "error",
	},
};
