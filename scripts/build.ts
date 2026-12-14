const result = await Bun.build({
	entrypoints: ["src/scan/text/index.ts", "src/cli/cli.ts"],
	outdir: "./dist",
	format: "esm",
	target: "node",
});

if (!result.success) {
	for (const log of result.logs) console.error(log);
	process.exit(1);
}
