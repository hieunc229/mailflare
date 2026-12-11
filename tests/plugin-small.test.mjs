import assert from "node:assert/strict";
import test from "node:test";
import { bundle } from "./helpers/plugin-bundle.mjs";

const { r2, r2Plugin, videoCalls } = await bundle("small", `
	export { default as r2 } from "./packages/plugin-storage-r2/src/platform.ts";
	export { default as r2Plugin } from "./packages/plugin-storage-r2/src/index.ts";
	export { default as videoCalls } from "./packages/plugin-app-calls/src/index.ts";
`);

test("storage-r2 opens the BUCKET binding, or nothing without one", () => {
	const bucket = { get() {} };
	assert.equal(r2Plugin.id, "storage-r2");
	assert.equal(r2.type, "storage");
	assert.equal(r2.id, "r2");
	assert.equal(r2.open({ BUCKET: bucket }), bucket);
	assert.equal(r2.open({}), null);
});

test("calls shows one setup line and reports ok", async () => {
	assert.equal(videoCalls.id, "app-calls");
	const [check] = videoCalls.registers["setup.checks"];
	const result = await check.run({ env: {} });
	assert.equal(result.status, "ok");
	assert.match(result.message, /video provider/i);
});
