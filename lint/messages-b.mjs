// messages-b for the local rv rules.

export const UNKNOWN_CAST_MESSAGE =
	"Double cast via `as unknown as T` bypasses type safety. Use assertion functions or proper typing.";

export const RAW_RESPONSE_MESSAGE =
	"Unexpected `new Response()`. Use set.status, set.headers, and redirect() in Elysia handlers.";

export const RAW_LOCATOR_MESSAGE =
	"Raw page.locator() in spec file. Encapsulate in a POM method instead.";
