import type {
	AstNode,
	BinaryExpressionNode,
	CallExpressionNode,
	ClassDeclarationNode,
	IdentifierNode,
	ImportDeclarationNode,
	ImportSpecifierNode,
	LiteralNode,
	MemberExpressionNode,
	NewExpressionNode,
	ProgramNode,
	RuleContext,
	RuleMap,
	TSAsExpressionNode,
} from "../oxlint-types.d.ts";
import {
	findVariable,
	hasImportDef,
	isExpectCall,
	isInstanceMember,
	isTypeofUnary,
	propertyName,
} from "../helpers/ast.ts";
import { isNode, isStringLiteral } from "../helpers/guards.ts";
import {
	ARKTYPE_SPECIFIER,
	EXPECT_TYPEOF_MESSAGE,
	NO_WAIT_MESSAGE,
	STATIC_CLASS_MESSAGE,
	TEMPLATE_MESSAGE,
} from "../helpers/messages.ts";
import {
	RAW_LOCATOR_MESSAGE,
	RAW_RESPONSE_MESSAGE,
	TO_BE_INSTANCE_MESSAGE,
	UNKNOWN_CAST_MESSAGE,
} from "../helpers/messages-more.ts";
import { isIdentifierNamed } from "../helpers/naming.ts";
import { collectSchemaStrings, reportSchemaIssues } from "../helpers/schema.ts";
import type { SchemaString } from "../helpers/schema.ts";

function isImportSpecifierNode(node: AstNode | undefined): node is ImportSpecifierNode {
	return (
		node?.type === "ImportSpecifier" ||
		node?.type === "ImportDefaultSpecifier" ||
		node?.type === "ImportNamespaceSpecifier"
	);
}

export const coreRules = {
	"no-wait-for-timeout": {
		meta: { type: "problem", docs: { description: "Disallow waitForTimeout calls" }, schema: [] },
		create(context: RuleContext) {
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
		create(context: RuleContext) {
			return {
				BinaryExpression(node) {
					if (!isNode<BinaryExpressionNode>(node, "BinaryExpression")) return;
					if (node.operator !== "+") return;
					if (isStringLiteral(node.left) || isStringLiteral(node.right)) {
						context.report({ node, message: TEMPLATE_MESSAGE });
					}
				},
			};
		},
	},

	"no-static-classes": {
		meta: { type: "problem", docs: { description: "Disallow static-only classes" }, schema: [] },
		create(context: RuleContext) {
			return {
				ClassDeclaration(node) {
					if (!isNode<ClassDeclarationNode>(node, "ClassDeclaration")) return;
					if (!node.id || typeof node.id.name !== "string") return;
					const members = node.body?.body;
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
		create(context: RuleContext) {
			return {
				CallExpression(node) {
					if (!isNode<CallExpressionNode>(node, "CallExpression")) return;
					if (!isNode<MemberExpressionNode>(node.callee, "MemberExpression")) return;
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
		create(context: RuleContext) {
			return {
				CallExpression(node) {
					if (!isNode<CallExpressionNode>(node, "CallExpression")) return;
					if (!isNode<MemberExpressionNode>(node.callee, "MemberExpression")) return;
					if (propertyName(node.callee) !== "toBeInstanceOf") return;
					if (!isExpectCall(node.callee.object)) return;
					const first = node.arguments[0];
					if (first?.type === "Identifier" && first.name === "ArkErrors") return;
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
		create(context: RuleContext) {
			return {
				TSAsExpression(node) {
					if (!isNode<TSAsExpressionNode>(node, "TSAsExpression")) return;
					const inner = node.expression;
					if (
						isNode<TSAsExpressionNode>(inner, "TSAsExpression") &&
						inner.typeAnnotation?.type === "TSUnknownKeyword"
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
		create(context: RuleContext) {
			let isElysia = false;
			return {
				Program(node) {
					isElysia = /from ['"]elysia['"]/.test(context.sourceCode.getText(node));
				},
				NewExpression(node) {
					if (!isElysia || !isNode<NewExpressionNode>(node, "NewExpression")) return;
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
		create(context: RuleContext) {
			let isSpec = false;
			return {
				Program(node) {
					isSpec = /test\.describe\s*\(/.test(context.sourceCode.getText(node));
				},
				CallExpression(node) {
					if (!isSpec || !isNode<CallExpressionNode>(node, "CallExpression")) return;
					const callee = node.callee;
					if (!isNode<MemberExpressionNode>(callee, "MemberExpression")) return;
					if (propertyName(callee) !== "locator") return;
					if (!isIdentifierNamed(callee.object, "page")) return;
					context.report({ node, message: RAW_LOCATOR_MESSAGE });
				},
			};
		},
	},

	"arktype-schema-strings": {
		meta: {
			type: "problem",
			docs: { description: "Validate ArkType schema strings" },
			schema: [],
		},
		create(context: RuleContext) {
			const typeLocals = new Set<string>();
			const namespaceLocals = new Set<string>();

			function collectImports(node: AstNode): void {
				if (!isNode<ProgramNode>(node, "Program")) return;
				for (const stmt of node.body) {
					if (!isNode<ImportDeclarationNode>(stmt, "ImportDeclaration")) continue;
					if (
						!isNode<LiteralNode>(stmt.source, "Literal") ||
						stmt.source.value !== ARKTYPE_SPECIFIER
					) {
						continue;
					}
					if (stmt.importKind === "type") continue;
					for (const spec of stmt.specifiers) {
						if (!isImportSpecifierNode(spec)) continue;
						if (spec.type === "ImportNamespaceSpecifier") {
							namespaceLocals.add(spec.local.name);
							continue;
						}
						if (spec.type !== "ImportSpecifier" || spec.importKind === "type") continue;
						const imported = spec.imported;
						const name = imported
							? isNode<IdentifierNode>(imported, "Identifier")
								? imported.name
								: isNode<LiteralNode>(imported, "Literal")
									? imported.value
									: undefined
							: undefined;
						if (name === "type") typeLocals.add(spec.local.name);
					}
				}
			}

			function resolvesTo(call: AstNode, name: string, nodeTypes: ReadonlySet<string>): boolean {
				return hasImportDef(findVariable(context.sourceCode.getScope(call), name), nodeTypes);
			}

			return {
				Program: collectImports,
				CallExpression(node) {
					if (!isNode<CallExpressionNode>(node, "CallExpression")) return;
					let isArkCall = false;
					const callee = node.callee;
					if (
						isNode<IdentifierNode>(callee, "Identifier") &&
						typeLocals.has(callee.name) &&
						resolvesTo(node, callee.name, new Set(["ImportSpecifier"]))
					) {
						isArkCall = true;
					} else if (
						isNode<MemberExpressionNode>(callee, "MemberExpression") &&
						propertyName(callee) === "type" &&
						isNode<IdentifierNode>(callee.object, "Identifier") &&
						namespaceLocals.has(callee.object.name) &&
						resolvesTo(node, callee.object.name, new Set(["ImportNamespaceSpecifier"]))
					) {
						isArkCall = true;
					}
					if (!isArkCall) return;
					const strings: SchemaString[] = [];
					for (const arg of node.arguments) collectSchemaStrings(arg, strings);
					for (const schema of strings) reportSchemaIssues(context, schema);
				},
			};
		},
	},
} satisfies RuleMap;
