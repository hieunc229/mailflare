import assert from "node:assert/strict";
import test from "node:test";
import { bundle } from "./helpers/plugin-bundle.mjs";

const { jitsiDomain, roomName, provider, plugin } = await bundle("jitsi", `
	export { jitsiDomain, roomName } from "./packages/plugin-calls-jitsi/src/room.ts";
	export { default as provider } from "./packages/plugin-calls-jitsi/src/video.ts";
	export { default as plugin } from "./packages/plugin-calls-jitsi/src/index.ts";
`);

test("plugin and provider are declared", () => {
	assert.equal(plugin.id, "calls-jitsi");
	assert.equal(provider.provider, "jitsi");
	assert.deepEqual(provider.env, ["JITSI_DOMAIN", "JITSI_SECRET"]);
});

test("jitsiDomain accepts plain hosts and strips scheme and slashes", () => {
	assert.equal(jitsiDomain("meet.example.com"), "meet.example.com");
	assert.equal(jitsiDomain("  HTTPS://Meet.Example.com/// "), "meet.example.com");
	assert.equal(jitsiDomain("meet.example.com:8443"), "meet.example.com:8443");
});

test("jitsiDomain falls back to the public server for anything odd", () => {
	for (const value of [undefined, "", "   ", "bad host", "evil.com/path", "a@b.com", "-x.com", "x.com?y=1"]) {
		assert.equal(jitsiDomain(value), "meet.jit.si", String(value));
	}
});

test("roomName is stable for one request id and secret", async () => {
	assert.equal(await roomName("req-1", "s"), await roomName("req-1", "s"));
});

test("roomName differs by request id and by secret", async () => {
	const base = await roomName("req-1", "s");
	assert.notEqual(base, await roomName("req-2", "s"));
	assert.notEqual(base, await roomName("req-1", "other"));
});

test("roomName has the expected shape and uses a default secret when empty", async () => {
	const name = await roomName("req-1", "");
	assert.match(name, /^mailflare-[a-z0-9]{20}$/);
	assert.equal(name, await roomName("req-1", ""));
});

test("ensureRoom returns the room id and a join URL on the configured server", async () => {
	const room = await provider.ensureRoom({ env: { JITSI_DOMAIN: "https://meet.example.com/", JITSI_SECRET: "s" } }, { requestId: "req-9" });
	assert.equal(room.providerRoomId, await roomName("req-9", "s"));
	assert.equal(room.joinUrl, `https://meet.example.com/${room.providerRoomId}`);
});

test("ensureRoom uses meet.jit.si when no domain is set, and asking twice gives the same room", async () => {
	const host = { env: {} };
	const a = await provider.ensureRoom(host, { requestId: "same" });
	const b = await provider.ensureRoom(host, { requestId: "same" });
	assert.deepEqual(a, b);
	assert.ok(a.joinUrl.startsWith("https://meet.jit.si/mailflare-"));
});
