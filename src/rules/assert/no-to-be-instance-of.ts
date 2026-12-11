import type * as ts from "typescript";
import { createViolation, type ASTRule, type RuleContext } from "../registry/rule.js";
import { is } from "../../typescript/compiler.ts";
import { readRuleContext } from "../registry/rule.ts";

const MESSAGE =
	"Unexpected `toBeInstanceOf()`. Use behavior-focused assertions instead of checking constructor types.";

export const noToBeInstanceOfRule: ASTRule = {
	name: "no-toBeInstanceOf",
	description: "Disallow expect(x).toBeInstanceOf() calls",
	severity: "error",
	visit(context: RuleContext, node: ts.Node): void {
		if (
			is.callExpression(node) &&
			is.propertyAccessExpression(node.expression) &&
			node.expression.name.getText(readRuleContext(context)[1]) === "toBeInstanceOf" &&
			is.callExpression(node.expression.expression) &&
			is.identifier(node.expression.expression.expression) &&
			node.expression.expression.expression.text === "expect"
		) {
			const arg = node.arguments[0];
			if (arg !== undefined && is.identifier(arg) && arg.text === "ArkErrors") return;
			createViolation(context, node, MESSAGE);
		}
	},
};
