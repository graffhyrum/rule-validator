// Intentional bad sample for the doctor AST smoke check.
// __fixtures__ is already on the default scan exclude list.
export const SMOKE_SOURCE = "const x = y as unknown as string;\npage.waitForTimeout(100);\n";
