import { PACK_JSON, PACK_JSONC, PACK_TS_SPECIFIER, RULE_VALIDATOR_CONFIG } from "../plan/pack.ts";

export const JSON_EXTENDS = `"extends": ["${PACK_JSON}"]`;
export const JSONC_EXTENDS = `"extends": ["${PACK_JSONC}"]`;
export const TS_IMPORT = `import { ${RULE_VALIDATOR_CONFIG} } from "${PACK_TS_SPECIFIER}";`;
export const TS_EXTENDS = `extends: [${RULE_VALIDATOR_CONFIG}]`;
