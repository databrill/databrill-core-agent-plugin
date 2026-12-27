import { Result } from "effect";
import postgres from "postgres";
import { runEffectPromise } from "./lib/effectCompat.ts";
import { parseWsidArgument } from "./lib/parseWsidArgument.ts";
import { resolveConnection } from "./lib/resolveConnection.ts";
import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";

type OutputFormat = "json" | "csv";
type QueryParameter =
	| null
	| string
	| number
	| boolean
	| readonly QueryParameter[]
	| { readonly [key: string]: QueryParameter };

interface QueryArguments {
	readonly file: string;
	readonly format: OutputFormat;
	readonly output?: string;
	readonly params: readonly QueryParameter[];
	readonly wsid: string;
}

const ALLOWED_START = /^(SELECT|WITH|EXPLAIN|SHOW|TABLE|VALUES)\b/i;

/**
 * The white space and comments before the first word. PostgreSQL nests block comments and this pattern does not, so
 * it refuses to match a block comment that contains `/*`. Otherwise it would take the first `*\/` for the end of the
 * comment, and `ALLOWED_START` would test a word that PostgreSQL still reads as part of it.
 */
const LEADING_COMMENTS = /^(?:\s|--[^\r\n]*|\/\*(?:(?!\/\*)[\s\S])*?\*\/)+/;

/** Thrown inside the transaction to end it with a rollback. It reports no failure. */
const ROLL_BACK = new Error("Roll back the read-only transaction");

function takeValue(remaining: Iterator<string>, option: string): string {
	const next = remaining.next();
	if (next.done === true || next.value.startsWith("--")) {
		throw new Error(`${option} requires a value`);
	}
	return next.value;
}

function validateJsonValue(value: unknown): QueryParameter {
	if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
		return value;
	}
	if (Array.isArray(value)) {
		return value.map(validateJsonValue);
	}
	if (typeof value === "object") {
		return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, validateJsonValue(nested)]));
	}
	throw new Error("--params contains a value that JSON cannot represent");
}

function parseParams(value: string): readonly QueryParameter[] {
	const parsed: unknown = JSON.parse(value);
	if (!Array.isArray(parsed)) {
		throw new Error("--params must be a JSON array");
	}
	return parsed.map(validateJsonValue);
}

/**
 * Reads the command line: `--wsid`, the optional `--format`, `--output` and `--params`, and exactly one
 * SQL file. Throws with the option's message or the usage line on anything else.
 */
export function parseArguments(args: readonly string[]): QueryArguments {
	const withWsid = Result.getOrThrow(parseWsidArgument(args));
	const positional: string[] = [];
	let format: OutputFormat = "json";
	let output: string | undefined;
	let params: readonly QueryParameter[] = [];

	const remaining = withWsid.rest.values();
	for (const argument of remaining) {
		if (argument === "--format") {
			const value = takeValue(remaining, "--format");
			if (value !== "json" && value !== "csv") {
				throw new Error("--format must be json or csv");
			}
			format = value;
			continue;
		}
		if (argument === "--output") {
			output = takeValue(remaining, "--output");
			continue;
		}
		if (argument === "--params") {
			params = parseParams(takeValue(remaining, "--params"));
			continue;
		}
		if (argument.startsWith("--")) {
			throw new Error(`Unknown option ${argument}`);
		}
		positional.push(argument);
	}

	const [file, ...extra] = positional;
	if (file === undefined || extra.length > 0) {
		throw new Error(
			"Usage: query.ts --wsid ID [--format json|csv] [--output FILE] [--params JSON_ARRAY] QUERY.sql",
		);
	}

	return { file, format, output, params, wsid: withWsid.wsid };
}

/**
 * Returns the trimmed text of the SQL file. Throws when it is empty or its first word is not one of `ALLOWED_START`.
 * That word is all it reads: PostgreSQL enforces the single statement and the read-only transaction (`main`).
 */
export function assertReadOnlyStatement(sqlText: string): string {
	const trimmed = sqlText.trim();
	const body = trimmed.replace(LEADING_COMMENTS, "");
	if (body === "") {
		throw new Error("SQL file is empty");
	}
	if (!ALLOWED_START.test(body)) {
		throw new Error("Statement must begin with SELECT, WITH, EXPLAIN, SHOW, TABLE, or VALUES");
	}

	return trimmed;
}

function csvCell(value: unknown): string {
	if (value === null || value === undefined) {
		return "";
	}
	const plain = typeof value === "object" ? JSON.stringify(value) : String(value);
	return /[",\r\n]/.test(plain) ? `"${plain.replaceAll('"', '""')}"` : plain;
}

/** Renders rows as CSV: the first row's keys as the header, then every row in that column order; `""` for none. */
export function renderCsv(rows: readonly Record<string, unknown>[]): string {
	const [first] = rows;
	if (first === undefined) {
		return "";
	}
	const columns = Object.keys(first);
	const lines = [columns.map(csvCell).join(",")];
	for (const row of rows) {
		lines.push(columns.map((column) => csvCell(row[column])).join(","));
	}
	return `${lines.join("\n")}\n`;
}

async function main(): Promise<void> {
	const args = parseArguments(process.argv.slice(2));
	const statement = assertReadOnlyStatement(await readFile(args.file, "utf8"));
	const connection = await runEffectPromise(resolveConnection(args.wsid));
	const sql = postgres(connection.database.postgresUrl, {
		max: 1,
		idle_timeout: 5,
		connect_timeout: 10,
	});

	try {
		let rows: readonly Record<string, unknown>[] = [];
		await sql
			.begin("read only", async (transaction) => {
				// `.cursor` selects the extended protocol, in which PostgreSQL refuses a second statement; without it,
				// postgres.js runs every statement of a text that has no parameters. A row limit of 0 means no limit, so the
				// promise resolves with all rows. The callback would miss those of `EXPLAIN` and `SHOW`.
				rows = Array.from(await transaction.unsafe(statement, [...args.params]).cursor(0, () => {}));
				// A read-only transaction still lets `EXPLAIN ANALYZE` create a table from a query. The rollback undoes it.
				throw ROLL_BACK;
			})
			.catch((error: unknown) => {
				if (error !== ROLL_BACK) {
					throw error;
				}
			});
		const rendered = args.format === "csv" ? renderCsv(rows) : `${JSON.stringify(rows, null, "\t")}\n`;
		if (args.output === undefined) {
			console.log(rendered.trimEnd());
		} else {
			await writeFile(args.output, rendered);
			console.error(`Wrote ${rows.length} row(s) to ${args.output}`);
		}
	} finally {
		await sql.end();
	}
}

if (import.meta.main) {
	main().catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	});
}
