import assert from "node:assert/strict";
import test from "node:test";
import { bundle, fakeSocket } from "./helpers/plugin-bundle.mjs";

const { connector, plugin, buildMime, encodeAddress, encodeHeaderText, envelopeAddress, sendSmtp, checkSmtp } = await bundle("email-smtp", `
	export { default as connector } from "./packages/plugin-email-smtp/src/mail.ts";
	export { default as plugin } from "./packages/plugin-email-smtp/src/index.ts";
	export { buildMime, encodeAddress, encodeHeaderText, envelopeAddress } from "./packages/plugin-email-smtp/src/mime.ts";
	export { sendSmtp, checkSmtp } from "./packages/plugin-email-smtp/src/client.ts";
`);

/** A scripted SMTP server. `ehlo` is the capability list it offers. */
function server({ ehlo = ["STARTTLS", "AUTH PLAIN LOGIN"], rcpt = "250 ok", auth = "235 ok" } = {}) {
	let inData = false;
	let data = "";
	const fake = fakeSocket({
		greeting: "220 hi\r\n",
		respond(text) {
			if (inData) {
				data += text;
				if (!data.endsWith("\r\n.\r\n")) return "";
				inData = false;
				fake.data = data;
				return "250 queued as 1\r\n";
			}
			if (text.startsWith("EHLO")) return [...ehlo.map((line) => `250-${line}`), "250 done"].join("\r\n") + "\r\n";
			if (text.startsWith("STARTTLS")) return "220 go\r\n";
			if (text.startsWith("AUTH LOGIN")) return "334 VXNlcm5hbWU6\r\n";
			if (text.startsWith("AUTH")) return `${auth}\r\n`;
			if (text.startsWith("MAIL")) return "250 ok\r\n";
			if (text.startsWith("RCPT")) return `${rcpt}\r\n`;
			if (text.startsWith("DATA")) { inData = true; data = ""; return "354 go\r\n"; }
			if (/^[A-Za-z0-9+/=]+\r\n$/.test(text)) return `${text.startsWith("c2VjcmV0") ? "235 ok" : "334 UGFzc3dvcmQ6"}\r\n`;
			return "";
		},
	});
	return fake;
}
const config = (fake, extra = {}) => ({ hostname: "smtp.test", port: 587, security: "starttls", username: "u", password: "secret", clientName: "x.com", connect: async () => fake.socket, ...extra });

test("plugin lists the SMTP settings and warns about missing ones", () => {
	assert.equal(plugin.id, "email-smtp");
	const check = plugin.registers["setup.checks"][0];
	assert.equal(check.run({ env: {} }).status, "warning");
	assert.match(check.run({ env: { SMTP_HOST: "h" } }).message, /SMTP_USER, SMTP_PASSWORD/);
	assert.equal(check.run({ env: { SMTP_HOST: "h", SMTP_USER: "u", SMTP_PASSWORD: "p" } }).status, "ok");
});

test("encodeHeaderText encodes non-ASCII and flattens line breaks", () => {
	assert.equal(encodeHeaderText("Hello"), "Hello");
	assert.equal(encodeHeaderText("a\r\nb"), "a b");
	const encoded = encodeHeaderText("Café");
	assert.match(encoded, /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
	assert.equal(Buffer.from(encoded.slice(10, -2), "base64").toString(), "Café");
});

test("encodeAddress keeps the address, quotes the name and encodes non-ASCII names", () => {
	assert.equal(encodeAddress("a@b.com"), "a@b.com");
	assert.equal(encodeAddress("Ann <a@b.com>"), '"Ann" <a@b.com>');
	assert.equal(encodeAddress('"A \\"x\\" B" <a@b.com>'), '"A \\"x\\" B" <a@b.com>');
	assert.equal(encodeAddress("<a@b.com>"), "<a@b.com>");
	assert.match(encodeAddress("Zoë <z@b.com>"), /^=\?UTF-8\?B\?.+\?= <z@b\.com>$/);
	assert.equal(encodeAddress("a@b.com\r\nBcc: x@y.com"), "a@b.comBcc: x@y.com");
});

test("envelopeAddress takes the bare address", () => {
	assert.equal(envelopeAddress("Ann <a@b.com>"), "a@b.com");
	assert.equal(envelopeAddress(" a@b.com "), "a@b.com");
});

test("buildMime: plain text message has headers, no Bcc and a base64 body", () => {
	const mime = buildMime({ from: "Me <me@x.com>", to: ["a@y.com", "b@y.com"], cc: ["c@y.com"], bcc: ["hidden@y.com"], subject: "Hi", text: "hello" }, "<id@x.com>");
	assert.match(mime, /^Message-ID: <id@x\.com>\r\n/);
	assert.match(mime, /\r\nTo: a@y\.com, b@y\.com\r\n/);
	assert.match(mime, /\r\nCc: c@y\.com\r\n/);
	assert.doesNotMatch(mime, /hidden@y\.com/i);
	assert.match(mime, /Content-Type: text\/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\naGVsbG8=/);
});

test("buildMime: text plus html is multipart/alternative; html alone is text/html", () => {
	const both = buildMime({ from: "a@x.com", to: ["b@y.com"], subject: "s", text: "t", html: "<p>t</p>" }, "<1@x>");
	assert.match(both, /Content-Type: multipart\/alternative; boundary="(=_alt_[0-9a-f]+)"/);
	assert.match(both, /text\/plain[\s\S]*text\/html/);
	const html = buildMime({ from: "a@x.com", to: ["b@y.com"], subject: "s", html: "<p>t</p>" }, "<1@x>");
	assert.match(html, /Content-Type: text\/html; charset=utf-8\r\nContent-Transfer-Encoding: base64/);
});

test("buildMime: attachments make multipart/mixed with disposition and content id", () => {
	const mime = buildMime({
		from: "a@x.com", to: ["b@y.com"], subject: "s", text: "t",
		attachments: [{ filename: 'a "q".txt', type: "text/plain", content: new Uint8Array([104, 105]).buffer, disposition: "attachment" }, { filename: "i.png", type: "image/png", content: new Uint8Array([1]).buffer, disposition: "inline", contentId: "<cid1>" }],
	}, "<1@x>");
	assert.match(mime, /Content-Type: multipart\/mixed; boundary="=_mixed_/);
	assert.match(mime, /Content-Disposition: attachment; filename="a \\"q\\"\.txt"/);
	assert.match(mime, /Content-ID: <cid1>/);
	assert.match(mime, /\r\n\r\naGk=\r\n/);
});

test("buildMime: extra headers pass through but cannot replace the core ones", () => {
	const mime = buildMime({ from: "a@x.com", to: ["b@y.com"], subject: "s", text: "t", headers: { "In-Reply-To": "<p@x>", Subject: "evil", "Message-ID": "<evil>", "Bad Name:": "v" } }, "<1@x>");
	assert.match(mime, /\r\nIn-Reply-To: <p@x>\r\n/);
	assert.doesNotMatch(mime, /evil/);
	assert.doesNotMatch(mime, /Bad Name/);
});

test("sendSmtp runs STARTTLS, authenticates, sends the envelope and the message", async () => {
	const fake = server();
	const reply = await sendSmtp(config(fake), { from: "me@x.com", to: ["a@y.com", "b@y.com"] }, "Subject: s\r\n\r\n.hidden dot\r\n");
	assert.equal(reply, "queued as 1");
	assert.equal(fake.state.upgraded, 1);
	const wire = fake.sent.join("");
	assert.match(wire, /AUTH PLAIN /);
	assert.ok(wire.indexOf("STARTTLS") < wire.indexOf("AUTH PLAIN"), "TLS before the password");
	assert.match(wire, /MAIL FROM:<me@x\.com>\r\nRCPT TO:<a@y\.com>\r\nRCPT TO:<b@y\.com>\r\nDATA\r\n/);
	assert.match(fake.data, /\r\n\.\.hidden dot\r\n\.\r\n$/, "leading dots are doubled");
	assert.equal(fake.state.closed, true);
});

test("sendSmtp uses AUTH LOGIN when PLAIN is not offered", async () => {
	const fake = server({ ehlo: ["STARTTLS", "AUTH LOGIN"] });
	await sendSmtp(config(fake), { from: "me@x.com", to: ["a@y.com"] }, "Subject: s\r\n\r\nbody\r\n");
	assert.match(fake.sent.join(""), /AUTH LOGIN\r\n/);
});

test("sendSmtp refuses STARTTLS-less servers, plain-text passwords and unknown AUTH methods", async () => {
	await assert.rejects(sendSmtp(config(server({ ehlo: ["AUTH PLAIN"] })), { from: "a@x.com", to: ["b@y.com"] }, "x"), /does not offer STARTTLS/);
	await assert.rejects(sendSmtp(config(server(), { security: "none" }), { from: "a@x.com", to: ["b@y.com"] }, "x"), /without TLS/);
	await assert.rejects(sendSmtp(config(server({ ehlo: ["STARTTLS", "AUTH XOAUTH2"] })), { from: "a@x.com", to: ["b@y.com"] }, "x"), /no AUTH method/);
});

test("sendSmtp reports a rejected recipient and a failed login, and closes the connection", async () => {
	const rejected = server({ rcpt: "550 no such user" });
	await assert.rejects(sendSmtp(config(rejected), { from: "a@x.com", to: ["b@y.com"] }, "x"), /SMTP RCPT failed: 550 no such user/);
	assert.equal(rejected.state.closed, true);
	const bad = server({ auth: "535 bad credentials" });
	await assert.rejects(sendSmtp(config(bad), { from: "a@x.com", to: ["b@y.com"] }, "x"), /authentication failed: 535/);
	assert.equal(bad.state.closed, true);
});

test("sendSmtp without a username skips authentication", async () => {
	const fake = server({ ehlo: [] });
	await sendSmtp(config(fake, { security: "tls", username: undefined }), { from: "a@x.com", to: ["b@y.com"] }, "x\r\n");
	assert.doesNotMatch(fake.sent.join(""), /AUTH/);
});

test("checkSmtp logs in and quits without sending mail", async () => {
	const fake = server();
	await checkSmtp(config(fake));
	const wire = fake.sent.join("");
	assert.match(wire, /QUIT\r\n$/);
	assert.doesNotMatch(wire, /MAIL FROM/);
});

const host = (env, fake) => ({ env, connect: async (options) => { host.options = options; return fake.socket; } });

test("connector.configure picks default ports and validates settings", async () => {
	const base = { SMTP_HOST: "smtp.test", SMTP_USER: "u", SMTP_PASSWORD: "p" };
	const fake = server();
	assert.equal((await connector.configure(host(base, fake))).port, 587);
	assert.equal((await connector.configure(host({ ...base, SMTP_SECURITY: "TLS" }, fake))).port, 465);
	assert.equal((await connector.configure(host({ ...base, SMTP_PORT: "2525" }, fake))).port, 2525);
	await assert.rejects(connector.configure(host({}, fake)), /Set SMTP_HOST/);
	await assert.rejects(connector.configure(host({ ...base, SMTP_SECURITY: "ssl" }, fake)), /SMTP_SECURITY must be/);
	await assert.rejects(connector.configure(host({ ...base, SMTP_PORT: "70000" }, fake)), /not a valid port/);
	await assert.rejects(connector.configure(host({ ...base, SMTP_PORT: "abc" }, fake)), /not a valid port/);
});

test("connector.send delivers to to, cc and bcc once each and returns the message id", async () => {
	const fake = server();
	const config = await connector.configure(host({ SMTP_HOST: "smtp.test", SMTP_USER: "u", SMTP_PASSWORD: "secret" }, fake));
	const result = await connector.send(config, { from: "Me <me@x.com>", to: ["a@y.com"], cc: ["a@y.com"], bcc: ["Hid <h@y.com>"], subject: "s", text: "t" });
	assert.match(result.messageId, /^<[0-9a-f-]+@x\.com>$/);
	const wire = fake.sent.join("");
	assert.equal(wire.match(/RCPT TO:/g).length, 2);
	assert.match(wire, /RCPT TO:<h@y\.com>/);
	assert.match(wire, /EHLO x\.com/);
	assert.doesNotMatch(fake.data, /h@y\.com/);
});

test("connector.send keeps a Message-ID the caller supplied", async () => {
	const fake = server();
	const config = await connector.configure(host({ SMTP_HOST: "smtp.test", SMTP_USER: "u", SMTP_PASSWORD: "secret" }, fake));
	const result = await connector.send(config, { from: "me@x.com", to: ["a@y.com"], subject: "s", text: "t", headers: { "Message-ID": "<mine@x.com>" } });
	assert.equal(result.messageId, "<mine@x.com>");
});

test("connector.queries: configured and check", async () => {
	assert.equal(await connector.queries.configured({ env: {} }), false);
	assert.equal(await connector.queries.configured({ env: { SMTP_HOST: " h " } }), true);
	const fake = server();
	assert.deepEqual(await connector.queries.check(host({ SMTP_HOST: "smtp.test", SMTP_USER: "u", SMTP_PASSWORD: "secret" }, fake)), { ok: true });
	const failed = await connector.queries.check(host({}, fake));
	assert.equal(failed.ok, false);
	assert.match(failed.error, /Set SMTP_HOST/);
});
