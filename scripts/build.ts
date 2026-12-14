const result = await Bun.build({
	entrypoints: ["src/scan/text/index.ts", "src/cli/cli.ts"],
	outdir: "./dist",
	format: "esm",
	target: "node",
	// Keep dependencies and peerDependencies in node_modules. The default
	// inlines them, which copies typescript into every entry.
	packages: "external",
	// package.json exports dist/index.js and dist/cli.js.
	naming: "[name].[ext]",
});

if (!result.success) {
	for (const log of result.logs) console.error(log);
	process.exit(1);
}
