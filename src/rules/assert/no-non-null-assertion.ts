import type * as ts from "typescript";
import { createViolation, type ASTRule, type RuleContext } from "../registry/rule.js";
import { is } from "../../typescript/compiler.ts";

const MESSAGE =
	"Unexpected non-null assertion (`!`). Use an `assertDefined<T>(x: T): asserts x is NonNullable<T>` guard function, or narrow the type explicitly.";

export const noNonNullAssertionRule: ASTRule = {
	name: "no-non-null-assertion",
	description: "Disallow non-null assertions using the ! operator",
	severity: "error",
	visit(context: RuleContext, node: ts.Node): void {
		if (is.nonNullExpression(node)) {
			createViolation(context, node, MESSAGE);
		}
	},
};
