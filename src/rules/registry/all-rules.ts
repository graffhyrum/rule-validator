import { arktypeSchemaStringsRule } from "../schema/arktype-schema-strings.js";
import { noExpectTypeofToBeRule } from "../assert/no-expect-typeof-tobe.js";
import { noNonNullAssertionRule } from "../assert/no-non-null-assertion.js";
import { noStaticClassesRule } from "../style/no-static-classes.js";
import { noToBeInstanceOfRule } from "../assert/no-to-be-instance-of.js";
import { noUnknownAsCastRule } from "../style/no-unknown-as-cast.js";
import { noWaitForTimeoutRule } from "../run/no-wait-for-timeout.js";
import { preferBunFileIoRule } from "../fs/prefer-bun-file-io.js";
import type { ASTRule } from "./rule.js";
import { templateLiteralsOnlyRule } from "../style/template-literals-only.js";
import { typePredicateNameRule } from "../schema/type-predicate-name.js";

// `no-raw-response-in-elysia` is intentionally absent here: detecting `new Response()`
// (excluding proc.stdout) is a structural surface-pattern that regex handles reliably
// without needing scope, type, or control-flow information from a full AST walk.
export const AST_RULES: ASTRule[] = [
	arktypeSchemaStringsRule,
	noExpectTypeofToBeRule,
	noNonNullAssertionRule,
	noStaticClassesRule,
	noToBeInstanceOfRule,
	noUnknownAsCastRule,
	noWaitForTimeoutRule,
	preferBunFileIoRule,
	templateLiteralsOnlyRule,
	typePredicateNameRule,
];
