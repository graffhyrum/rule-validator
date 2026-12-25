import type {
	AstNode,
	IdentifierNode,
	RuleContext,
	RuleMap,
	TSTypePredicateNode,
} from "../oxlint-types.d.ts";
import { exportedName } from "../helpers/ast.ts";
import { createFsVisitors } from "../helpers/fs.ts";
import { ASSERT_NAME, GUARD_NAME, isAstNode, isNode, PREDICATE_OWNERS } from "../helpers/guards.ts";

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
					const name = predicateOwnerName(ancestors);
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
			fixable: "code",
			schema: [],
		},
		create: createFsVisitors,
	},
} satisfies RuleMap;

function predicateOwnerName(ancestors: readonly unknown[]): string | undefined {
	for (let i = ancestors.length - 1; i >= 0; i -= 1) {
		const ancestor = ancestors[i];
		if (!isAstNode(ancestor) || !PREDICATE_OWNERS.has(ancestor.type)) continue;
		const name = ownerName(ancestor);
		if (name !== undefined) return name;
	}
	return undefined;
}

function ownerName(ancestor: AstNode): string | undefined {
	if ("id" in ancestor && ancestor.id && isNode<IdentifierNode>(ancestor.id, "Identifier")) {
		return ancestor.id.name;
	}
	if ("key" in ancestor && ancestor.key) return exportedName(ancestor.key);
	return undefined;
}
