import { GUARD_NAME, ASSERT_NAME, PREDICATE_OWNERS } from "../helpers/naming-helpers.mjs";
import { propertyName, literalString } from "../helpers/ast-helpers.mjs";
import {
	REPLACEABLE_FS,
	moduleKind,
	requireSpecifier,
	isRequireFs,
	shouldSkipFsCall,
	fsMessage,
	resolveFsCall,
} from "../helpers/fs-helpers.mjs";

export const advancedRules = {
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
