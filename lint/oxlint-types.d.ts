// Types for the AST, context, and rules that oxlint's JS plugin runtime
// supplies. plugins-dev only exports RuleTester, so every contract here is
// derived from it rather than hand-rolled in parallel.

import type { RuleTester } from "oxlint/plugins-dev";

type TesterRule = Parameters<typeof RuleTester.prototype.run>[1];
type CreateRule = Extract<TesterRule, { create: (context: never) => unknown }>;

export type Rule = TesterRule;
export type RuleContext = Parameters<CreateRule["create"]>[0];
export type Visitor = ReturnType<CreateRule["create"]>;
export type SourceCode = RuleContext["sourceCode"];
export type Scope = ReturnType<SourceCode["getScope"]>;
export type Variable = Scope["variables"][number];
export type Definition = Variable["defs"][number];
export type Diagnostic = Parameters<RuleContext["report"]>[0];
export type RuleMeta = NonNullable<CreateRule["meta"]>;
export type VisitorKey = keyof Visitor;

type NodeFor<K extends keyof Visitor> = Parameters<NonNullable<Visitor[K]>>[0];

export type AstNode = NodeFor<string>;
export type IdentifierNode = NodeFor<"Identifier">;
export type LiteralNode = NodeFor<"Literal">;
export type StringLiteral = Extract<LiteralNode, { value: string }>;
export type MemberExpressionNode = NodeFor<"MemberExpression">;
export type CallExpressionNode = NodeFor<"CallExpression">;
export type NewExpressionNode = NodeFor<"NewExpression">;
export type BinaryExpressionNode = NodeFor<"BinaryExpression">;
export type UnaryExpressionNode = NodeFor<"UnaryExpression">;
export type ClassDeclarationNode = NodeFor<"ClassDeclaration">;
export type ClassBodyNode = NonNullable<ClassDeclarationNode["body"]>;
export type ProgramNode = NodeFor<"Program">;
export type ImportDeclarationNode = NodeFor<"ImportDeclaration">;
export type ImportSpecifierNode = ImportDeclarationNode["specifiers"][number];
export type VariableDeclaratorNode = NodeFor<"VariableDeclarator">;
export type ObjectPatternNode = NodeFor<"ObjectPattern">;
export type ObjectExpressionNode = NodeFor<"ObjectExpression">;
export type PropertyNode = NodeFor<"Property">;
export type TSAsExpressionNode = NodeFor<"TSAsExpression">;
export type TSTypePredicateNode = NodeFor<"TSTypePredicate">;
export type TemplateLiteralNode = NodeFor<"TemplateLiteral">;
export type TemplateElementNode = TemplateLiteralNode["quasis"][number];
export type TSImportEqualsDeclarationNode = NodeFor<"TSImportEqualsDeclaration">;
export type TSExternalModuleReferenceNode = NodeFor<"TSExternalModuleReference">;

export interface AstEdit {
	readonly range: [number, number];
	readonly text: string;
}

export type RuleMap = Readonly<Record<string, Rule>>;

export interface Plugin {
	readonly meta: { readonly name: string; readonly version: string };
	readonly rules: RuleMap;
}
