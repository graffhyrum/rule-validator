import type {
	CallExpressionNode,
	IdentifierNode,
	LiteralNode,
	ProgramNode,
	RuleContext,
	RuleMap,
	TSTypePredicateNode,
} from "../oxlint-types.d.ts";
import {
	createFsBindings,
	fsMessage,
	recordFsDeclarator,
	recordFsImport,
	resolveFsCall,
	shouldSkipFsCall,
} from "../helpers/fs.ts";
import { isAstNode, isNode } from "../helpers/guards.ts";
import { ASSERT_NAME, GUARD_NAME, PREDICATE_OWNERS } from "../helpers/naming.ts";

export const advancedRules = {
	"type-predicate-name": {
		meta: {
			type: "problem",
			docs: { description: "Name type predicates is/has/assert" },
			schema: [],
		},
		create(context: RuleContext) {
			return {
				TSTypePredicate(node) {
					if (!isNode<TSTypePredicateNode>(node, "TSTypePredicate")) return;
					const ancestors = context.sourceCode.getAncestors(node);
					let name: string | undefined;
					for (let i = ancestors.length - 1; i >= 0; i -= 1) {
						const ancestor = ancestors[i];
						if (!isAstNode(ancestor) || !PREDICATE_OWNERS.has(ancestor.type)) continue;
						if (
							"id" in ancestor &&
							ancestor.id &&
							isNode<IdentifierNode>(ancestor.id, "Identifier")
						) {
							name = ancestor.id.name;
							break;
						}
						if ("key" in ancestor && ancestor.key) {
							const keyNode = ancestor.key;
							const key = isNode<IdentifierNode>(keyNode, "Identifier")
								? keyNode.name
								: isNode<LiteralNode>(keyNode, "Literal")
									? keyNode.value
									: undefined;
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
		create(context: RuleContext) {
			const bindings = createFsBindings();
			return {
				Program(node) {
					if (!isNode<ProgramNode>(node, "Program")) return;
					for (const stmt of node.body) recordFsImport(bindings, stmt);
				},
				VariableDeclarator(node) {
					recordFsDeclarator(bindings, node);
				},
				CallExpression(node) {
					if (!isNode<CallExpressionNode>(node, "CallExpression")) return;
					const symbol = resolveFsCall(node, bindings);
					if (!symbol || shouldSkipFsCall(symbol, node)) return;
					context.report({ node, message: fsMessage(symbol, node) });
				},
			};
		},
	},
} satisfies RuleMap;
