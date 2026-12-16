// schema-helpers for the local rv rules.

const BARE_INSTANCEOF = /\binstanceof(?!\s*\()/;

const CONSTRAINT_RE = /\.(min|max|pattern)\s*\(/g;

const FORMAT_RE =
	/\.(alphanumeric|nonnegative|nonpositive|alpha|email|hex|integer|lowercase|negative|numeric|positive|uppercase|url|uuid)\b/g;

const BARE_INSTANCEOF_MESSAGE =
	'ArkType schema strings do not use instanceof. Use a built-in name such as "Date", or type.instanceOf(Class) for a constructor.';

const SCHEMA_SKIP_TYPES = new Set([
	"CallExpression",
	"ArrowFunctionExpression",
	"FunctionExpression",
	"FunctionDeclaration",
]);

const NON_CHILD_KEYS = new Set(["parent", "loc", "range", "start", "end", "tokens", "comments"]);

function isAstNode(value) {
	return value !== null && typeof value === "object" && typeof value.type === "string";
}

function schemaString(node) {
	if (node.type === "Literal" && typeof node.value === "string") return node.value;
	if (node.type !== "TemplateLiteral" || node.expressions.length > 0) return undefined;
	const quasi = node.quasis[0];
	const value = quasi?.value;
	const text = value && (value.cooked ?? value.raw);
	return typeof text === "string" ? text : undefined;
}

export function collectSchemaStrings(node, out) {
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

function firstMatch(regex, text) {
	for (const match of text.matchAll(regex)) return match;
	return undefined;
}

function firstMatchAfter(regex, text, index) {
	for (const match of text.matchAll(regex)) {
		if (match.index !== undefined && match.index > index) return match;
	}
	return undefined;
}

export function reportSchemaIssues(context, schema) {
	if (BARE_INSTANCEOF.test(schema.text)) {
		context.report({ node: schema.node, message: BARE_INSTANCEOF_MESSAGE });
	}
	const constraint = firstMatch(CONSTRAINT_RE, schema.text);
	if (!constraint) return;
	const format = firstMatchAfter(FORMAT_RE, schema.text, constraint.index);
	if (!format) return;
	const basis = format[1];
	const kind = constraint[1];
	context.report({
		node: schema.node,
		message: `ArkType keyword ${basis} comes after ${kind}. Put ${basis} first.`,
	});
}
