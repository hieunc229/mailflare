import assert from "node:assert/strict";
import test from "node:test";
import { bundle } from "./helpers/plugin-bundle.mjs";

const { connector, sendWithCloudflare, adaptCloudflareMessage, plugin } = await bundle("email-cloudflare", `
	export { default as connector } from "./packages/plugin-email-cloudflare/src/mail.ts";
	export { sendWithCloudflare } from "./packages/plugin-email-cloudflare/src/send.ts";
	export { adaptCloudflareMessage } from "./packages/plugin-email-cloudflare/src/inbound.ts";
	export { default as plugin } from "./packages/plugin-email-cloudflare/src/index.ts";
`);

test("connector declares the cloudflare provider and the EMAIL binding", () => {
	assert.equal(plugin.id, "email-cloudflare");
	assert.equal(connector.provider, "cloudflare");
	assert.deepEqual(connector.bindings, ["EMAIL"]);
	assert.equal(connector.systemMail.variable, "CF_SYSTEM_EMAIL_FROM");
});

test("configure returns the EMAIL binding, and explains when it is missing", async () => {
	const email = { send: async () => ({ messageId: "x" }) };
	assert.deepEqual(await connector.configure({ bindings: { EMAIL: email } }), { email });
	await assert.rejects(connector.configure({ bindings: {} }), /no EMAIL binding/);
});

test("send passes recipients, headers and attachments, and returns the message id", async () => {
	let sent;
	const email = { send: async (message) => { sent = message; return { messageId: "<m1@cf>" }; } };
	const result = await sendWithCloudflare({ email }, {
		from: "a@x.com", to: ["b@y.com"], cc: ["c@y.com"], bcc: ["d@y.com"], subject: "Hi", text: "t", html: "<p>t</p>",
		headers: { "In-Reply-To": "<p@x>" },
		attachments: [
			{ filename: "a.txt", type: "text/plain", content: new Uint8Array([1]), disposition: "attachment" },
			{ filename: "i.png", type: "image/png", content: new Uint8Array([2]), disposition: "inline", contentId: "cid1" },
			{ filename: "j.png", type: "image/png", content: new Uint8Array([3]), disposition: "inline" },
		],
	});
	assert.deepEqual(result, { messageId: "<m1@cf>" });
	assert.deepEqual(sent.cc, ["c@y.com"]);
	assert.deepEqual(sent.bcc, ["d@y.com"]);
	assert.deepEqual(sent.headers, { "In-Reply-To": "<p@x>" });
	assert.equal(sent.attachments[0].disposition, "attachment");
	assert.equal(sent.attachments[1].contentId, "cid1");
	// Inline without a content id is sent as a plain attachment.
	assert.equal(sent.attachments[2].disposition, "attachment");
	assert.equal("contentId" in sent.attachments[2], false);
});

test("send leaves out empty cc, bcc and headers", async () => {
	let sent;
	const email = { send: async (message) => { sent = message; return { messageId: "m" }; } };
	await sendWithCloudflare({ email }, { from: "a@x.com", to: ["b@y.com"], cc: [], bcc: [], subject: "s", text: "t", headers: {} });
	assert.equal("cc" in sent, false);
	assert.equal("bcc" in sent, false);
	assert.equal(sent.headers, undefined);
});

test("adaptCloudflareMessage exposes the live message and its reject and forward", async () => {
	const calls = [];
	const live = {
		from: "a@x.com", to: "b@y.com", headers: new Headers({ Subject: "Hi", "X-A": "1" }), rawSize: 5,
		raw: new Blob(["hello"]).stream(),
		setReject: (reason) => calls.push(["reject", reason]),
		forward: async (destination, headers) => calls.push(["forward", destination, headers.get("x-f")]),
	};
	const adapter = adaptCloudflareMessage(live);
	assert.equal(adapter.from, "a@x.com");
	assert.equal(adapter.to, "b@y.com");
	assert.equal(adapter.rawSize, 5);
	assert.equal(adapter.headers.subject, "Hi");
	assert.equal(new TextDecoder().decode(await adapter.raw()), "hello");
	adapter.reject("no");
	await adapter.forward("z@z.com", { "x-f": "1" });
	assert.deepEqual(calls, [["reject", "no"], ["forward", "z@z.com", "1"]]);
});

test("the connector has no setup, view or cleanup work of its own", async () => {
	assert.equal(await connector.receiving.view(), null);
	assert.equal(await connector.receiving.presence(), null);
	assert.equal(await connector.receiving.setup(), undefined);
	assert.equal(await connector.sending.remove(), undefined);
});
