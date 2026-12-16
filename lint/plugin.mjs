/**
 * Local ESLint-compatible oxlint JS plugin implementing the rule-validator
 * custom rule set for the benchmark comparison. Rules use the plain
 * `create(context)` visitor API; no external dependencies.
 */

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

function collectSchemaStrings(node, out) {
	if (!node || typeof node !== "object") return;
	if (node.type === "Literal" && typeof node.value === "string") {
		out.push({ node, text: node.value });
		return;
	}
	if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
		const quasi = node.quasis[0];
		const value = quasi && quasi.value;
		const text = value && (value.cooked ?? value.raw);
		if (typeof text === "string") out.push({ node, text });
		return;
	}
	if (
		node.type === "CallExpression" ||
		node.type === "ArrowFunctionExpression" ||
		node.type === "FunctionExpression" ||
		node.type === "FunctionDeclaration"
	) {
		return;
	}
	for (const key of Object.keys(node)) {
		if (
			key === "parent" ||
			key === "loc" ||
			key === "range" ||
			key === "start" ||
			key === "end" ||
			key === "tokens" ||
			key === "comments"
		) {
			continue;
		}
		const value = node[key];
		if (Array.isArray(value)) {
			for (const child of value) {
				if (child && typeof child === "object" && typeof child.type === "string") {
					collectSchemaStrings(child, out);
				}
			}
		} else if (value && typeof value === "object" && typeof value.type === "string") {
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

const rules = {
	"no-wait-for-timeout": {
		meta: { type: "problem", docs: { description: "Disallow waitForTimeout calls" }, schema: [] },
		create(context) {
			return {
				CallExpression(node) {
					if (propertyName(node.callee) === "waitForTimeout") {
						context.report({ node, message: NO_WAIT_MESSAGE });
					}
				},
			};
		},
	},

	"template-literals-only": {
		meta: { type: "problem", docs: { description: "Require template literals" }, schema: [] },
		create(context) {
			return {
				BinaryExpression(node) {
					if (node.operator !== "+") return;
					if (literalString(node.left) || literalString(node.right)) {
						context.report({ node, message: TEMPLATE_MESSAGE });
					}
				},
			};
		},
	},

	"no-static-classes": {
		meta: { type: "problem", docs: { description: "Disallow static-only classes" }, schema: [] },
		create(context) {
			return {
				ClassDeclaration(node) {
					if (!node.id || typeof node.id.name !== "string") return;
					const members = node.body && node.body.body;
					if (!members || members.length === 0) return;
					if (members.some(isInstanceMember)) return;
					context.report({ node, message: STATIC_CLASS_MESSAGE });
				},
			};
		},
	},

	"no-expect-typeof-tobe": {
		meta: {
			type: "problem",
			docs: { description: "Disallow expect(typeof x).toBe()" },
			schema: [],
		},
		create(context) {
			return {
				CallExpression(node) {
					if (propertyName(node.callee) !== "toBe") return;
					const inner = node.callee.object;
					if (!isExpectCall(inner) || inner.arguments.length !== 1) return;
					if (isTypeofUnary(inner.arguments[0])) {
						context.report({ node, message: EXPECT_TYPEOF_MESSAGE });
					}
				},
			};
		},
	},

	"no-to-be-instance-of": {
		meta: {
			type: "problem",
			docs: { description: "Disallow expect(x).toBeInstanceOf()" },
			schema: [],
		},
		create(context) {
			return {
				CallExpression(node) {
					if (propertyName(node.callee) !== "toBeInstanceOf") return;
					if (!isExpectCall(node.callee.object)) return;
					const first = node.arguments[0];
					if (first && first.type === "Identifier" && first.name === "ArkErrors") return;
					context.report({ node, message: TO_BE_INSTANCE_MESSAGE });
				},
			};
		},
	},

	"no-unknown-as-cast": {
		meta: {
			type: "problem",
			docs: { description: "Disallow as unknown as T double casts" },
			schema: [],
		},
		create(context) {
			return {
				TSAsExpression(node) {
					const inner = node.expression;
					if (
						inner &&
						inner.type === "TSAsExpression" &&
						inner.typeAnnotation &&
						inner.typeAnnotation.type === "TSUnknownKeyword"
					) {
						context.report({ node, message: UNKNOWN_CAST_MESSAGE });
					}
				},
			};
		},
	},

	"no-raw-response-in-elysia": {
		meta: {
			type: "suggestion",
			docs: { description: "Disallow raw Response in Elysia files" },
			schema: [],
		},
		create(context) {
			let isElysia = false;
			return {
				Program(node) {
					isElysia = /from ['"]elysia['"]/.test(context.sourceCode.getText(node));
				},
				NewExpression(node) {
					if (!isElysia) return;
					if (!isIdentifierNamed(node.callee, "Response")) return;
					const first = node.arguments[0];
					if (first && context.sourceCode.getText(first).startsWith("proc.")) return;
					context.report({ node, message: RAW_RESPONSE_MESSAGE });
				},
			};
		},
	},

	"no-raw-locator-in-spec": {
		meta: {
			type: "problem",
			docs: { description: "Disallow page.locator in spec files" },
			schema: [],
		},
		create(context) {
			let isSpec = false;
			return {
				Program(node) {
					isSpec = /test\.describe\s*\(/.test(context.sourceCode.getText(node));
				},
				CallExpression(node) {
					if (!isSpec) return;
					const callee = node.callee;
					if (!callee || callee.type !== "MemberExpression") return;
					if (propertyName(callee) !== "locator") return;
					if (!isIdentifierNamed(callee.object, "page")) return;
					context.report({ node, message: RAW_LOCATOR_MESSAGE });
				},
			};
		},
	},

	"arktype-schema-strings": {
		meta: { type: "problem", docs: { description: "Validate ArkType schema strings" }, schema: [] },
		create(context) {
			const typeLocals = new Set();
			const namespaceLocals = new Set();

			function collectImports(node) {
				for (const stmt of node.body) {
					if (stmt.type !== "ImportDeclaration") continue;
					if (!literalString(stmt.source) || stmt.source.value !== ARKTYPE_SPECIFIER) continue;
					if (stmt.importKind === "type") continue;
					for (const spec of stmt.specifiers) {
						if (spec.type === "ImportNamespaceSpecifier") {
							namespaceLocals.add(spec.local.name);
							continue;
						}
						if (spec.type !== "ImportSpecifier" || spec.importKind === "type") continue;
						const imported = spec.imported && (spec.imported.name ?? spec.imported.value);
						if (imported === "type") typeLocals.add(spec.local.name);
					}
				}
			}

			function resolvesTo(call, name, nodeTypes) {
				const variable = findVariable(context.sourceCode.getScope(call), name);
				return hasImportDef(variable, nodeTypes);
			}

			return {
				Program: collectImports,
				CallExpression(node) {
					let isArkCall = false;
					const callee = node.callee;
					if (
						callee.type === "Identifier" &&
						typeLocals.has(callee.name) &&
						resolvesTo(node, callee.name, new Set(["ImportSpecifier"]))
					) {
						isArkCall = true;
					} else if (
						callee.type === "MemberExpression" &&
						propertyName(callee) === "type" &&
						callee.object.type === "Identifier" &&
						namespaceLocals.has(callee.object.name) &&
						resolvesTo(node, callee.object.name, new Set(["ImportNamespaceSpecifier"]))
					) {
						isArkCall = true;
					}
					if (!isArkCall) return;
					const strings = [];
					for (const arg of node.arguments) collectSchemaStrings(arg, strings);
					for (const schema of strings) reportSchemaIssues(context, schema);
				},
			};
		},
	},

	"type-predicate-name": {
		meta: {
			type: "problem",
			docs: { description: "Name type predicates is/has/assert" },
			schema: [],
		},
		create(context) {
			return {
				TSTypePredicate(node) {
					const ancestors = context.sourceCode.getAncestors(node);
					let name;
					for (let i = ancestors.length - 1; i >= 0; i -= 1) {
						const ancestor = ancestors[i];
						if (!PREDICATE_OWNERS.has(ancestor.type)) continue;
						if (ancestor.id && typeof ancestor.id.name === "string") {
							name = ancestor.id.name;
							break;
						}
						if (ancestor.key) {
							const key = ancestor.key.name ?? ancestor.key.value;
							if (typeof key === "string") {
								name = key;
								break;
							}
						}
					}
					if (name === undefined) return;
					const isAssertion = node.asserts === true;
					const allowed = isAssertion ? ASSERT_NAME : GUARD_NAME;
					if (allowed.test(name)) return;
					context.report({
						node,
						message: isAssertion
							? `Assertion function ${name} must start with assert, is, or has.`
							: `Type predicate ${name} must start with is or has.`,
					});
				},
			};
		},
	},

	"prefer-bun-file-io": {
		meta: {
			type: "suggestion",
			docs: { description: "Prefer Bun.file/Bun.write over fs" },
			schema: [],
		},
		create(context) {
			const bindings = {
				moduleLocals: new Map(),
				namedLocals: new Map(),
				promisesAliases: new Set(),
			};

			function recordObjectPattern(pattern, kind) {
				for (const prop of pattern.properties) {
					if (prop.type !== "Property") continue;
					const exported = prop.key && (prop.key.name ?? prop.key.value);
					const local = prop.value && prop.value.name;
					if (exported === undefined || typeof local !== "string") continue;
					if (exported === "default") {
						bindings.moduleLocals.set(local, kind);
					} else if (exported === "promises" && kind === "fs") {
						bindings.promisesAliases.add(local);
						bindings.moduleLocals.set(local, "fs-promises");
					} else if (REPLACEABLE_FS.has(exported)) {
						bindings.namedLocals.set(local, exported);
					}
				}
			}

			function recordRequire(declarator) {
				const init = declarator.init;
				if (!init) return;
				if (isRequireFs(init)) {
					const kind = moduleKind(requireSpecifier(init));
					if (declarator.id.type === "Identifier") {
						bindings.moduleLocals.set(declarator.id.name, kind);
					} else if (declarator.id.type === "ObjectPattern") {
						recordObjectPattern(declarator.id, kind);
					}
					return;
				}
				if (
					init.type === "MemberExpression" &&
					propertyName(init) === "promises" &&
					isRequireFs(init.object)
				) {
					if (declarator.id.type === "Identifier") {
						bindings.promisesAliases.add(declarator.id.name);
						bindings.moduleLocals.set(declarator.id.name, "fs-promises");
					}
				}
			}

			return {
				Program(node) {
					for (const stmt of node.body) {
						if (stmt.type === "ImportDeclaration") {
							if (!literalString(stmt.source)) continue;
							const kind = moduleKind(stmt.source.value);
							if (!kind || stmt.importKind === "type") continue;
							for (const spec of stmt.specifiers) {
								const local = spec.local && spec.local.name;
								if (typeof local !== "string") continue;
								if (
									spec.type === "ImportDefaultSpecifier" ||
									spec.type === "ImportNamespaceSpecifier"
								) {
									bindings.moduleLocals.set(local, kind);
									continue;
								}
								if (spec.type !== "ImportSpecifier" || spec.importKind === "type") continue;
								const exported = spec.imported && (spec.imported.name ?? spec.imported.value);
								if (exported === "promises" && kind === "fs") {
									bindings.promisesAliases.add(local);
									bindings.moduleLocals.set(local, "fs-promises");
								} else if (REPLACEABLE_FS.has(exported)) {
									bindings.namedLocals.set(local, exported);
								}
							}
							continue;
						}
						if (
							stmt.type === "TSImportEqualsDeclaration" &&
							stmt.moduleReference &&
							stmt.moduleReference.type === "TSExternalModuleReference"
						) {
							const expression = stmt.moduleReference.expression;
							if (literalString(expression)) {
								const kind = moduleKind(expression.value);
								if (kind) bindings.moduleLocals.set(stmt.id.name, kind);
							}
						}
					}
				},
				VariableDeclarator: recordRequire,
				CallExpression(node) {
					const symbol = resolveFsCall(node, bindings);
					if (!symbol || shouldSkipFsCall(symbol, node)) return;
					context.report({ node, message: fsMessage(symbol, node) });
				},
			};
		},
	},
};

export default {
	meta: { name: "rv", version: "1.0.0" },
	rules,
};
