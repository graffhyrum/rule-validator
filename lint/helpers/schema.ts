import type { AstNode, LiteralNode, RuleContext, TemplateLiteralNode } from "../oxlint-types.d.ts";
import { isAstNode, isNode } from "./guards.ts";

export interface SchemaString {
	readonly node: AstNode;
	readonly text: string;
}

const BARE_INSTANCEOF = /\binstanceof(?!\s*\()/;

const CONSTRAINT_RE = /\.(min|max|pattern)\s*\(/g;

const FORMAT_RE =
	/\.(alphanumeric|nonnegative|nonpositive|alpha|email|hex|integer|lowercase|negative|numeric|positive|uppercase|url|uuid)\b/g;

const BARE_INSTANCEOF_MESSAGE =
	'ArkType schema strings do not use instanceof. Use a built-in name such as "Date", or type.instanceOf(Class) for a constructor.';

const SCHEMA_SKIP_TYPES: ReadonlySet<string> = new Set([
	"CallExpression",
	"ArrowFunctionExpression",
	"FunctionExpression",
	"FunctionDeclaration",
]);

const NON_CHILD_KEYS: ReadonlySet<string> = new Set([
	"parent",
	"loc",
	"range",
	"start",
	"end",
	"tokens",
	"comments",
]);

function schemaString(node: AstNode): string | undefined {
	if (isNode<LiteralNode>(node, "Literal") && typeof node.value === "string") return node.value;
	if (!isNode<TemplateLiteralNode>(node, "TemplateLiteral") || node.expressions.length > 0) {
		return undefined;
	}
	const quasi = node.quasis[0];
	const value = quasi?.value;
	const text = value && (value.cooked ?? value.raw);
	return typeof text === "string" ? text : undefined;
}

export function collectSchemaStrings(node: unknown, out: SchemaString[]): void {
	if (!isAstNode(node)) return;
	const text = schemaString(node);
	if (text !== undefined) {
		out.push({ node, text });
		return;
	}
	if (SCHEMA_SKIP_TYPES.has(node.type)) return;
	for (const [key, value] of Object.entries(node)) {
		if (NON_CHILD_KEYS.has(key)) continue;
		if (Array.isArray(value)) {
			for (const child of value) collectSchemaStrings(child, out);
		} else {
			collectSchemaStrings(value, out);
		}
	}
}

function firstMatch(regex: RegExp, text: string): RegExpMatchArray | undefined {
	for (const match of text.matchAll(regex)) return match;
	return undefined;
}

function firstMatchAfter(regex: RegExp, text: string, index: number): RegExpMatchArray | undefined {
	for (const match of text.matchAll(regex)) {
		if (match.index !== undefined && match.index > index) return match;
	}
	return undefined;
}

export function reportSchemaIssues(context: RuleContext, schema: SchemaString): void {
	if (BARE_INSTANCEOF.test(schema.text)) {
		context.report({ node: schema.node, message: BARE_INSTANCEOF_MESSAGE });
	}
	const constraint = firstMatch(CONSTRAINT_RE, schema.text);
	if (!constraint) return;
	const format = firstMatchAfter(FORMAT_RE, schema.text, constraint.index ?? -1);
	if (!format) return;
	const basis = format[1];
	const kind = constraint[1];
	if (basis === undefined || kind === undefined) return;
	context.report({
		node: schema.node,
		message: `ArkType keyword ${basis} comes after ${kind}. Put ${basis} first.`,
	});
}
