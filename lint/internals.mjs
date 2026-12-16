// Shared helpers for the local rv rules.
const ARKTYPE_SPECIFIER = "arktype";
const FS_MODULES = new Set(["fs", "node:fs", "fs/promises", "node:fs/promises"]);
const REPLACEABLE_FS = new Set([
	"readFile",
	"readFileSync",
	"writeFile",
	"writeFileSync",
	"existsSync",
	"unlink",
	"unlinkSync",
	"copyFile",
	"copyFileSync",
]);

const BARE_INSTANCEOF = /\binstanceof(?!\s*\()/;
const CONSTRAINT_RE = /\.(min|max|pattern)\s*\(/g;
const FORMAT_RE =
	/\.(alphanumeric|nonnegative|nonpositive|alpha|email|hex|integer|lowercase|negative|numeric|positive|uppercase|url|uuid)\b/g;

const BARE_INSTANCEOF_MESSAGE =
	'ArkType schema strings do not use instanceof. Use a built-in name such as "Date", or type.instanceOf(Class) for a constructor.';

const NO_WAIT_MESSAGE =
	"Unexpected static timeout. Use Playwright auto-waiting or web-first assertions instead.";
const TEMPLATE_MESSAGE = "Use template literals instead of string concatenation.";
const STATIC_CLASS_MESSAGE = "Static-only class detected. Convert to module-level functions.";
const EXPECT_TYPEOF_MESSAGE =
	"Unexpected `expect(typeof x).toBe()`. Use TypeScript types or schema assertions instead of runtime type checks.";
const TO_BE_INSTANCE_MESSAGE =
	"Unexpected `toBeInstanceOf()`. Use behavior-focused assertions instead of checking constructor types.";
const UNKNOWN_CAST_MESSAGE =
	"Double cast via `as unknown as T` bypasses type safety. Use assertion functions or proper typing.";
const RAW_RESPONSE_MESSAGE =
	"Unexpected `new Response()`. Use set.status, set.headers, and redirect() in Elysia handlers.";
const RAW_LOCATOR_MESSAGE = "Raw page.locator() in spec file. Encapsulate in a POM method instead.";

const GUARD_NAME = /^(is|has)[A-Z]/;
const ASSERT_NAME = /^(is|has|assert)[A-Z]/;
const PREDICATE_OWNERS = new Set([
	"FunctionDeclaration",
	"FunctionExpression",
	"MethodDefinition",
	"TSMethodSignature",
	"TSAbstractMethodDefinition",
	"VariableDeclarator",
	"PropertyDefinition",
	"TSPropertySignature",
	"Property",
	"AccessorProperty",
]);

function propertyName(node) {
	if (!node || node.type !== "MemberExpression" || node.computed) return undefined;
	const prop = node.property;
	if (prop && prop.type === "Identifier") return prop.name;
	return undefined;
}

function literalString(node) {
	return node && node.type === "Literal" && typeof node.value === "string";
}

function findVariable(scope, name) {
	let current = scope;
	while (current) {
		const found = current.set && current.set.get(name);
		if (found) return found;
		current = current.upper;
	}
	return undefined;
}

function hasImportDef(variable, nodeTypes) {
	return Boolean(
		variable &&
		variable.defs.some(
			(def) => def.type === "ImportBinding" && nodeTypes.has(def.node && def.node.type),
		),
	);
}

function isExpectCall(node) {
	if (!node || node.type !== "CallExpression") return false;
	return node.callee && node.callee.type === "Identifier" && node.callee.name === "expect";
}

function isTypeofUnary(node) {
	return Boolean(node && node.type === "UnaryExpression" && node.operator === "typeof");
}

function isInstanceMember(member) {
	if (!member) return false;
	if (member.static === true) return false;
	return (
		member.type === "MethodDefinition" ||
		member.type === "PropertyDefinition" ||
		member.type === "AccessorProperty" ||
		member.type === "TSAbstractMethodDefinition" ||
		member.type === "TSAbstractPropertyDefinition"
	);
}

/* ------------------------------------------------------------------ *
 * ArkType schema string helpers (rule 9)
 * ------------------------------------------------------------------ */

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

function collectSchemaStrings(node, out) {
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

function reportSchemaIssues(context, schema) {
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

/* ------------------------------------------------------------------ *
 * fs binding helpers (rule 11)
 * ------------------------------------------------------------------ */

function moduleKind(specifier) {
	if (!FS_MODULES.has(specifier)) return undefined;
	return specifier.endsWith("promises") ? "fs-promises" : "fs";
}

function requireSpecifier(node) {
	if (!node || node.type !== "CallExpression") return undefined;
	if (!isIdentifierNamed(node.callee, "require")) return undefined;
	const first = node.arguments[0];
	if (!literalString(first)) return undefined;
	return first.value;
}

function isIdentifierNamed(node, name) {
	return Boolean(node && node.type === "Identifier" && node.name === name);
}

function isRequireFs(node) {
	const spec = requireSpecifier(node);
	return spec !== undefined && FS_MODULES.has(spec);
}

function unwrapAs(node) {
	let current = node;
	while (current && current.type === "TSAsExpression") current = current.expression;
	return current;
}

function objectPropertyString(object, wanted, lowercase = true) {
	if (!object || object.type !== "ObjectExpression") return undefined;
	for (const prop of object.properties) {
		if (prop.type !== "Property") continue;
		const key = prop.key && (prop.key.name ?? prop.key.value);
		if (key !== wanted) continue;
		const value = unwrapAs(prop.value);
		if (literalString(value)) return lowercase ? value.value.toLowerCase() : value.value;
	}
	return undefined;
}

function encodingOf(call) {
	const second = call.arguments[1];
	if (!second) return undefined;
	if (literalString(second)) return second.value.toLowerCase();
	return objectPropertyString(second, "encoding");
}

function shouldSkipFsCall(symbol, call) {
	if (symbol === "writeFile" || symbol === "writeFileSync") {
		for (const arg of call.arguments) {
			const flag = objectPropertyString(arg, "flag", false);
			if (flag !== undefined && (/^a/.test(flag) || flag.includes("x"))) return true;
		}
		return false;
	}
	if (symbol === "copyFile" || symbol === "copyFileSync") {
		return call.arguments.length > 2;
	}
	if (symbol === "readFile" || symbol === "readFileSync") {
		const encoding = encodingOf(call);
		return encoding === "base64" || encoding === "hex";
	}
	return false;
}

function fsMessage(symbol, call) {
	if (symbol === "readFile" || symbol === "readFileSync") {
		const encoding = encodingOf(call);
		if (encoding === "utf8" || encoding === "utf-8") {
			return `Prefer Bun.file(path).text() over ${symbol} for UTF-8 reads.`;
		}
		return `Prefer Bun.file(path).bytes() over ${symbol}.`;
	}
	return `Prefer Bun over ${symbol}.`;
}

function resolveFsCall(call, bindings) {
	const callee = call.callee;
	if (callee.type === "Identifier") {
		return bindings.namedLocals.get(callee.name);
	}
	if (callee.type !== "MemberExpression") return undefined;
	const symbol = propertyName(callee);
	if (!symbol || !REPLACEABLE_FS.has(symbol)) return undefined;
	const object = callee.object;
	if (isRequireFs(object)) return symbol;
	if (object.type === "Identifier") {
		if (bindings.moduleLocals.has(object.name) || bindings.promisesAliases.has(object.name)) {
			return symbol;
		}
		return undefined;
	}
	if (object.type === "MemberExpression" && propertyName(object) === "promises") {
		const root = object.object;
		if (root.type === "Identifier" && bindings.moduleLocals.get(root.name) === "fs") {
			return symbol;
		}
		if (isRequireFs(root)) return symbol;
	}
	return undefined;
}

/* ------------------------------------------------------------------ *
 * Rules
 * ------------------------------------------------------------------ */
export {
	ARKTYPE_SPECIFIER,
	FS_MODULES,
	REPLACEABLE_FS,
	BARE_INSTANCEOF,
	CONSTRAINT_RE,
	FORMAT_RE,
	BARE_INSTANCEOF_MESSAGE,
	NO_WAIT_MESSAGE,
	TEMPLATE_MESSAGE,
	STATIC_CLASS_MESSAGE,
	EXPECT_TYPEOF_MESSAGE,
	TO_BE_INSTANCE_MESSAGE,
	UNKNOWN_CAST_MESSAGE,
	RAW_RESPONSE_MESSAGE,
	RAW_LOCATOR_MESSAGE,
	GUARD_NAME,
	ASSERT_NAME,
	PREDICATE_OWNERS,
	propertyName,
	literalString,
	findVariable,
	hasImportDef,
	isExpectCall,
	isTypeofUnary,
	isInstanceMember,
	SCHEMA_SKIP_TYPES,
	NON_CHILD_KEYS,
	isAstNode,
	schemaString,
	collectSchemaStrings,
	firstMatch,
	firstMatchAfter,
	reportSchemaIssues,
	moduleKind,
	requireSpecifier,
	isIdentifierNamed,
	isRequireFs,
	unwrapAs,
	objectPropertyString,
	encodingOf,
	shouldSkipFsCall,
	fsMessage,
	resolveFsCall,
};
