# rule-validator

rule-validator checks TypeScript and JavaScript files against a fixed set of rules. You run the check with its command-line interface (CLI). After a build, your code can call the regular-expression scan.

Findings include `waitForTimeout` calls, non-null assertions written with `!`, `as unknown as` casts, and string concatenation. Each finding names the file, the line, and the column.

The process exits with code 1 when it reports an error. Continuous integration (CI) can fail the job on that exit code. Warnings don't fail the process.

Run it when a TypeScript or JavaScript project must fail CI on these patterns. Separate rules cover Playwright, Bun, Elysia, and ArkType.

The CLI runs regular-expression rules and TypeScript abstract syntax tree (AST) rules together. It drops a duplicate when both passes report the same file, line, column, and rule. You skip paths in `rule-validator.config.json`. `--json` prints one JSON object for scripts.

[![CI](https://github.com/graffhyrum/rule-validator/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/graffhyrum/rule-validator/actions/workflows/ci.yml?query=branch%3Amain)

## Run a scan

Install [Bun](https://bun.sh) 1.4.3. [The CI workflow](.github/workflows/ci.yml) installs that version.

```shell
git clone https://github.com/graffhyrum/rule-validator.git
cd rule-validator
bun install
bun run validate
```

`bun run validate` scans `**/*.{ts,tsx,js,jsx}` from the current directory. The report has a header, any findings, and a footer. Exit code 0 means there were no errors. In this repository the default scan prints `prefer-bun-file-io` warnings and exits 0.

To scan fewer files, quote the glob so the shell passes `*` through unchanged.

```shell
bun run src/cli.ts "src/**/*.ts"
```

## Use it in another project

`@graff/rule-validator` is private in `package.json`.

Register the package from this repository:

```shell
bun link
```

In the other project, link it and run the default scan:

```shell
bun link @graff/rule-validator
bun run rule-validator
```

The library entry is `dist/index.js`. Build this repository before you import the package.

```shell
bun run build
```

`scanFiles` runs the regular-expression rules. It doesn't run the AST rules. `violations` is set when you pass `{ json: true }`.

```typescript
import { scanFiles } from "@graff/rule-validator";

const result = await scanFiles("src/**/*.ts", { json: true });
```

The exported names are in [src/index.ts](src/index.ts).

## Pass a pattern or request JSON

From this repository, run `bun run src/cli.ts`. After you link the package, run `bun run rule-validator`. `--help` prints `Usage: rule-validator [options] [pattern]`.

You can pass these arguments:

- `pattern` selects the files. The default is `**/*.{ts,tsx,js,jsx}`.
- `--json` prints one JSON object and skips the text report.
- `-V, --version` prints the `version` field from `package.json`.
- `-h, --help` prints scan help.

The JSON object has `errorCount`, `warningCount`, `fileCount`, and `violations`. Each violation has `file`, `line`, `column`, `rule`, `message`, `severity`, and `match`. `fileCount` counts files in the regular-expression pass.

The process exits 0 when `errorCount` is 0. It exits 1 when `errorCount` is greater than 0. A scan that fails before it finishes also exits 1.

## Rules the scan reports

An `error` makes the process exit 1. A `warning` leaves the exit code at 0.

| Rule                        | Severity | What it flags                                                                                                                                                       |
| --------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-waitForTimeout`         | error    | A Playwright `waitForTimeout()` call                                                                                                                                |
| `no-non-null-assertion`     | error    | A non-null assertion written with `!`                                                                                                                               |
| `no-unknown-as-cast`        | error    | An `as unknown as` cast                                                                                                                                             |
| `no-expect-typeof-tobe`     | error    | An `expect(typeof value).toBe()` call                                                                                                                               |
| `no-toBeInstanceOf`         | error    | An `expect(value).toBeInstanceOf()` call, other than `ArkErrors`                                                                                                    |
| `no-static-classes`         | error    | A class with only static members, or an exported class whose name ends in `Impl`                                                                                    |
| `template-literals-only`    | error    | String concatenation                                                                                                                                                |
| `type-predicate-name`       | error    | A type predicate whose name doesn't start with `is` or `has` plus an uppercase letter. An assertion function may also start with `assert` plus an uppercase letter. |
| `arktype-schema-strings`    | error    | An ArkType schema string with a bare `instanceof`, or with `min`, `max`, or `pattern` before a format keyword                                                       |
| `prefer-bun-file-io`        | warning  | A `node:fs` file call that `Bun.file` or `Bun.write` can replace                                                                                                    |
| `no-raw-response-in-elysia` | warning  | A `new Response()` call in a file that imports `elysia`. A call that starts with `new Response(proc.` is ignored.                                                   |
| `no-raw-locator-in-spec`    | error    | A `page.locator()` call in a file that contains `test.describe(`                                                                                                    |

Each implementation is under [src/rules](src/rules).

## Skip paths

Put `rule-validator.config.json` in the project. The CLI checks the working directory, then each parent directory, and uses the first file with that name.

```json
{
	"exclude": ["legacy/**"],
	"rules": {
		"no-non-null-assertion": {
			"exclude": ["src/generated/**"]
		}
	}
}
```

`exclude` adds globs. It doesn't remove the built-in skips. A rule's `exclude` list skips that rule for matching files. No config file means the built-in skips alone.

An empty object is a valid config. Invalid JSON exits 1. A value that fails the schema exits 1.

The schema is in [src/config.ts](src/config.ts). The built-in globs are in [src/exclude-patterns.ts](src/exclude-patterns.ts).

## Work on this repository

`bun test` runs the tests. `bun run vet` rewrites files when a fixer has an edit. [The CI workflow](.github/workflows/ci.yml) runs `bun run vet` on pull requests and on pushes to `main`. The steps are the `vet` script in [package.json](package.json).

`bun run src/cli.ts doctor` diagnoses this tool. `bun run src/cli.ts doctor --help` lists its options.

Coding rules for this repository are in [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE). Release notes are in [CHANGELOG.md](CHANGELOG.md).
