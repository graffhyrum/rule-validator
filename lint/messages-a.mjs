// messages-a for the local rv rules.

export const ARKTYPE_SPECIFIER = "arktype";

export const NO_WAIT_MESSAGE =
	"Unexpected static timeout. Use Playwright auto-waiting or web-first assertions instead.";

export const TEMPLATE_MESSAGE = "Use template literals instead of string concatenation.";

export const STATIC_CLASS_MESSAGE =
	"Static-only class detected. Convert to module-level functions.";

export const EXPECT_TYPEOF_MESSAGE =
	"Unexpected `expect(typeof x).toBe()`. Use TypeScript types or schema assertions instead of runtime type checks.";

export const TO_BE_INSTANCE_MESSAGE =
	"Unexpected `toBeInstanceOf()`. Use behavior-focused assertions instead of checking constructor types.";
