import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const directory = mkdtempSync(join(root, "tests", ".tmp-name-plus-ban-"));
after(() => rmSync(directory, { recursive: true, force: true }));
await build({
	stdin: {
		contents: `export { mailboxSchema, createMailboxAliasSchema, accountMailboxSchema } from "./src/lib/validators.ts";`,
		resolveDir: root,
		sourcefile: "name-plus-ban-entry.ts",
	},
	outfile: join(directory, "entry.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	logLevel: "silent",
});
const { mailboxSchema, createMailboxAliasSchema, accountMailboxSchema } = await import(pathToFileURL(join(directory, "entry.mjs")).href);

test("new mailbox and alias names cannot contain +", () => {
	assert.equal(mailboxSchema.safeParse({ domainId: "d", localPart: "user+tag" }).success, false);
	assert.equal(accountMailboxSchema.safeParse({ domainId: "d", localPart: "user+tag" }).success, false);
	assert.equal(createMailboxAliasSchema.safeParse({ domainId: "d", localPart: "user+tag" }).success, false);
});

test("ordinary names are still accepted", () => {
	assert.equal(mailboxSchema.safeParse({ domainId: "d", localPart: "first.last-1" }).success, true);
	assert.equal(createMailboxAliasSchema.safeParse({ domainId: "d", localPart: "sales_team" }).success, true);
});
