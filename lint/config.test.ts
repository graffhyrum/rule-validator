import { expect, it } from "bun:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type Config = Record<string, unknown>;

const lintDir = dirname(fileURLToPath(import.meta.url));

const readConfig = async (name: string): Promise<Config> => {
	const text = await Bun.file(join(lintDir, name)).text();
	const noComments = text.replaceAll(/^[ \t]*\/\/.*$/gm, "");
	const source = noComments.replaceAll(/,(\s*[}\]])/g, "$1");

	return JSON.parse(source) as Config;
};

const jsonConfig = await readConfig(".oxlintrc.json");
const jsoncConfig = await readConfig(join("jsonc", ".oxlintrc.jsonc"));
const { ruleValidatorConfig } = (await import("./config.mjs")) as {
	ruleValidatorConfig: Config;
};

const configs = [jsonConfig, jsoncConfig, ruleValidatorConfig];

const declaration = await Bun.file(join(lintDir, "config.d.mts")).text();

it("config object ships a type declaration for strict consumers", () => {
	expect(declaration).toMatch(/export declare const ruleValidatorConfig:\s*OxlintConfig;/);
});

it("shipped configs do not silently disable native oxlint categories", () => {
	for (const config of configs) {
		expect(config).not.toHaveProperty("categories");
	}
});

it("json, jsonc, and oxlint.config.ts forms expose the same rules", () => {
	for (const config of [jsoncConfig, ruleValidatorConfig]) {
		expect(config.rules).toEqual(jsonConfig.rules);
	}
});
