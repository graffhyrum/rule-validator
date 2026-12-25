/** Quote one argument so a shell passes it through literally. */
export function shellQuote(value: string) {
	return `'${value.replaceAll("'", "'\\''")}'`;
}
