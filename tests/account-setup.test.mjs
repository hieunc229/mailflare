import assert from "node:assert/strict"
import { test } from "node:test"
import { build } from "esbuild"

const out = await build({
	entryPoints: ["src/lib/registers/account-setup.ts"],
	bundle: true,
	write: false,
	format: "esm",
	platform: "node",
})
const { runAccountSetup } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)

test("runs entries in order", async () => {
	const log = []
	const result = await runAccountSetup(
		[
			{ owner: "a", id: "1", run: async () => void log.push("1") },
			{ owner: "b", id: "2", run: async () => void log.push("2") },
		],
		{},
	)
	assert.equal(result.ok, true)
	assert.deepEqual(log, ["1", "2"])
})

test("failure undoes finished entries in reverse, including the failing one", async () => {
	const log = []
	const boom = new Error("boom")
	const result = await runAccountSetup(
		[
			{ owner: "a", id: "1", run: async () => void log.push("run1"), undo: async () => void log.push("undo1") },
			{ owner: "b", id: "2", run: async () => void log.push("run2"), undo: async () => void log.push("undo2") },
			{ owner: "c", id: "3", run: async () => { throw boom }, undo: async () => void log.push("undo3") },
			{ owner: "d", id: "4", run: async () => void log.push("run4") },
		],
		{},
	)
	assert.equal(result.ok, false)
	assert.equal(result.failed.error, boom)
	assert.equal(result.failed.owner, "c")
	assert.deepEqual(log, ["run1", "run2", "undo3", "undo2", "undo1"])
})

test("a failing undo is reported and does not stop the others", async () => {
	const log = []
	const result = await runAccountSetup(
		[
			{ owner: "a", id: "1", run: async () => {}, undo: async () => void log.push("undo1") },
			{ owner: "b", id: "2", run: async () => {}, undo: async () => { throw new Error("x") } },
			{ owner: "c", id: "3", run: async () => { throw new Error("y") } },
		],
		{},
	)
	assert.equal(result.ok, false)
	assert.equal(result.undoErrors.length, 1)
	assert.equal(result.undoErrors[0].id, "2")
	assert.deepEqual(log, ["undo1"])
})
