import {
	ARKTYPE_SPECIFIER,
	NO_WAIT_MESSAGE,
	TEMPLATE_MESSAGE,
	STATIC_CLASS_MESSAGE,
	EXPECT_TYPEOF_MESSAGE,
	TO_BE_INSTANCE_MESSAGE,
} from "../helpers/messages-a.mjs";
import {
	UNKNOWN_CAST_MESSAGE,
	RAW_RESPONSE_MESSAGE,
	RAW_LOCATOR_MESSAGE,
} from "../helpers/messages-b.mjs";
import {
	propertyName,
	literalString,
	findVariable,
	hasImportDef,
	isExpectCall,
	isTypeofUnary,
	isInstanceMember,
} from "../helpers/ast-helpers.mjs";
import { isIdentifierNamed } from "../helpers/naming-helpers.mjs";
import { collectSchemaStrings, reportSchemaIssues } from "../helpers/schema-helpers.mjs";

export const coreRules = {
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
};
