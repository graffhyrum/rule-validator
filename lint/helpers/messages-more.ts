export const TO_BE_INSTANCE_MESSAGE =
	"Unexpected `toBeInstanceOf()`. Use behavior-focused assertions instead of checking constructor types.";

export const UNKNOWN_CAST_MESSAGE =
	"Double cast via `as unknown as T` bypasses type safety. Use assertion functions or proper typing.";

export const RAW_RESPONSE_MESSAGE =
	"Unexpected `new Response()`. Use set.status, set.headers, and redirect() in Elysia handlers.";

export const RAW_LOCATOR_MESSAGE =
	"Raw page.locator() in spec file. Encapsulate in a POM method instead.";
