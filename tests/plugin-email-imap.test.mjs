import assert from "node:assert/strict";
import test from "node:test";
import { bundle, fakeSocket } from "./helpers/plugin-bundle.mjs";

const { connector, plugin, readHeaders, recipientsOf, pollImap, openImap, quote } = await bundle("email-imap", `
	export { default as connector } from "./packages/plugin-email-imap/src/mail.ts";
	export { default as plugin } from "./packages/plugin-email-imap/src/index.ts";
	export { readHeaders, recipientsOf, pollImap } from "./packages/plugin-email-imap/src/poll.ts";
	export { openImap, quote } from "./packages/plugin-email-imap/src/client.ts";
`);

const enc = (text) => new TextEncoder().encode(text);
const MAIL = "Return-Path: <sender@x.com>\r\nDelivered-To: Me@Y.com\r\nTo: Me@Y.com, other@y.com\r\nSubject: a\r\n folded\r\n\r\nbody\r\n";

/** A scripted IMAP server. `messages` maps UID to raw text; `found` is what UID SEARCH answers. */
function server({ messages = {}, found = [], uidValidity = 7, uidNext = 5, loginOk = true, sizes = {} } = {}) {
	const fake = fakeSocket({
		greeting: "* OK ready\r\n",
		respond(text, state) {
			const match = text.match(/^(A\d+) (.*)\r\n$/);
			if (!match) return "";
			const [, tag, command] = match;
			if (command === "STARTTLS") return `${tag} OK go\r\n`;
			if (command.startsWith("LOGIN")) return loginOk ? `${tag} OK in\r\n` : `${tag} NO bad login\r\n`;
			if (command.startsWith("EXAMINE")) return `* OK [UIDVALIDITY ${uidValidity}]\r\n* OK [UIDNEXT ${uidNext}]\r\n${tag} OK\r\n`;
			if (command.startsWith("UID SEARCH")) { state.search = command; return `* SEARCH ${found.join(" ")}\r\n${tag} OK\r\n`; }
			const size = command.match(/^UID FETCH (\d+) \(RFC822\.SIZE\)$/);
			if (size) return `* 1 FETCH (UID ${size[1]} RFC822.SIZE ${sizes[size[1]] ?? messages[size[1]]?.length ?? 0})\r\n${tag} OK\r\n`;
			const body = command.match(/^UID FETCH (\d+) \(BODY\.PEEK\[\]\)$/);
			if (body) return `* 1 FETCH (UID ${body[1]} BODY[] {${messages[body[1]].length}}\r\n${messages[body[1]]})\r\n${tag} OK\r\n`;
			return `${tag} OK\r\n`;
		},
	});
	return fake;
}
const config = (fake, extra = {}) => ({ hostname: "imap.test", port: 993, security: "tls", username: "u", password: 'p"w', mailbox: "INBOX", connect: async () => fake.socket, ...extra });

function bucket(initial) {
	const store = new Map(initial ? [["imap-state/cursor.json", initial]] : []);
	return { store, list: async () => ({ objects: [] }), get: async (key) => (store.has(key) ? { json: async () => JSON.parse(store.get(key)) } : null), put: async (key, value) => void store.set(key, value) };
}
const host = (fake, b, intakes, env = {}) => ({ env, bucket: b, connect: async () => fake.socket, intake: async (mail) => void intakes.push(mail) });

test("plugin warns about missing IMAP settings", () => {
	assert.equal(plugin.id, "email-imap");
	const check = plugin.registers["setup.checks"][0];
	assert.match(check.run({ env: { IMAP_HOST: "h" } }).message, /IMAP_USER, IMAP_PASSWORD/);
	assert.equal(check.run({ env: { IMAP_HOST: "h", IMAP_USER: "u", IMAP_PASSWORD: "p" } }).status, "ok");
});

test("quote escapes quotes and backslashes and drops line breaks", () => {
	assert.equal(quote('a"b\\c\r\nd'), '"a\\"b\\\\cd"');
});

test("readHeaders unfolds lines, lower-cases names and keeps repeats", () => {
	const headers = readHeaders(enc("Subject: a\r\n folded\r\nReceived: 1\r\nReceived: 2\r\n\r\nSubject: in body\r\n"));
	assert.deepEqual(headers.get("subject"), ["a folded"]);
	assert.deepEqual(headers.get("received"), ["1", "2"]);
});

test("recipientsOf lists delivery headers and visible recipients, lower-cased and de-duplicated", () => {
	const recipients = recipientsOf(readHeaders(enc(MAIL)));
	assert.deepEqual(recipients, ["me@y.com", "other@y.com"]);
	assert.deepEqual(recipientsOf(new Map()), []);
});

test("openImap logs in, examines the mailbox and reads UIDVALIDITY and UIDNEXT", async () => {
	const fake = server({ uidValidity: 42, uidNext: 100 });
	const { session, uidValidity, uidNext } = await openImap(config(fake));
	assert.equal(uidValidity, 42);
	assert.equal(uidNext, 100);
	assert.match(fake.sent.join(""), /LOGIN "u" "p\\"w"/);
	assert.match(fake.sent.join(""), /EXAMINE "INBOX"/);
	await session.close();
});

test("openImap refuses a plain connection and closes after a failed login", async () => {
	await assert.rejects(openImap(config(server(), { security: "none" })), /without TLS/);
	const fake = server({ loginOk: false });
	await assert.rejects(openImap(config(fake)), /IMAP LOGIN failed: NO bad login/);
	assert.equal(fake.state.closed, true);
});

test("openImap upgrades with STARTTLS before logging in", async () => {
	const fake = server();
	const { session } = await openImap(config(fake, { security: "starttls" }));
	assert.equal(fake.state.upgraded, 1);
	const wire = fake.sent.join("");
	assert.ok(wire.indexOf("STARTTLS") < wire.indexOf("LOGIN"));
	await session.close();
});

test("the first poll only records where the mailbox ends and imports nothing", async () => {
	const fake = server({ uidValidity: 7, uidNext: 5 });
	const b = bucket();
	const intakes = [];
	await pollImap(host(fake, b, intakes), config(fake));
	assert.deepEqual(JSON.parse(b.store.get("imap-state/cursor.json")), { uidValidity: 7, lastUid: 4 });
	assert.deepEqual(intakes, []);
	assert.equal(fake.state.closed, true);
});

test("a poll hands new mail to intake with the sender, recipients and raw bytes, and moves the cursor", async () => {
	const fake = server({ found: [5], messages: { 5: MAIL } });
	const b = bucket(JSON.stringify({ uidValidity: 7, lastUid: 4 }));
	const intakes = [];
	await pollImap(host(fake, b, intakes), config(fake));
	assert.equal(fake.state.search, "UID SEARCH UID 5:*");
	assert.equal(intakes.length, 1);
	assert.equal(intakes[0].from, "sender@x.com");
	assert.deepEqual(intakes[0].recipients, ["me@y.com", "other@y.com"]);
	assert.equal(new TextDecoder().decode(intakes[0].raw), MAIL);
	assert.equal(intakes[0].headers.subject, "a folded");
	assert.equal(JSON.parse(b.store.get("imap-state/cursor.json")).lastUid, 5);
});

test("IMAP answers UID 4 when the mailbox has nothing new; that old UID is ignored", async () => {
	const fake = server({ found: [4], messages: { 4: MAIL } });
	const b = bucket(JSON.stringify({ uidValidity: 7, lastUid: 4 }));
	const intakes = [];
	await pollImap(host(fake, b, intakes), config(fake));
	assert.deepEqual(intakes, []);
	assert.equal(JSON.parse(b.store.get("imap-state/cursor.json")).lastUid, 4);
});

test("an oversized or recipient-less message is skipped but the cursor still moves past it", async () => {
	const noRecipient = "Return-Path: <s@x.com>\r\nSubject: x\r\n\r\nbody\r\n";
	const fake = server({ found: [5, 6, 7], messages: { 5: MAIL, 6: noRecipient, 7: MAIL }, sizes: { 5: 26 * 1024 * 1024 } });
	const b = bucket(JSON.stringify({ uidValidity: 7, lastUid: 4 }));
	const intakes = [];
	await pollImap(host(fake, b, intakes), config(fake));
	assert.equal(intakes.length, 1, "only UID 7 is delivered");
	assert.equal(JSON.parse(b.store.get("imap-state/cursor.json")).lastUid, 7);
});

test("a changed UIDVALIDITY resets the cursor instead of importing the mailbox", async () => {
	const fake = server({ uidValidity: 9, uidNext: 50, found: [1, 2], messages: { 1: MAIL, 2: MAIL } });
	const b = bucket(JSON.stringify({ uidValidity: 7, lastUid: 4 }));
	const intakes = [];
	await pollImap(host(fake, b, intakes), config(fake));
	assert.deepEqual(intakes, []);
	assert.deepEqual(JSON.parse(b.store.get("imap-state/cursor.json")), { uidValidity: 9, lastUid: 49 });
});

test("a corrupt cursor is treated like a first run", async () => {
	const fake = server({ uidValidity: 7, uidNext: 3 });
	const b = bucket("not json");
	await pollImap(host(fake, b, []), config(fake));
	assert.deepEqual(JSON.parse(b.store.get("imap-state/cursor.json")), { uidValidity: 7, lastUid: 2 });
});

test("a failed intake leaves the cursor before that message so it is tried again", async () => {
	const fake = server({ found: [5, 6], messages: { 5: MAIL, 6: MAIL } });
	const b = bucket(JSON.stringify({ uidValidity: 7, lastUid: 4 }));
	let calls = 0;
	const h = { ...host(fake, b, []), intake: async () => { if (++calls === 2) throw new Error("boom"); } };
	await assert.rejects(pollImap(h, config(fake)), /boom/);
	assert.equal(JSON.parse(b.store.get("imap-state/cursor.json")).lastUid, 5);
	assert.equal(fake.state.closed, true);
});

test("connector.configure reads defaults and validates", async () => {
	const base = { IMAP_HOST: "imap.test", IMAP_USER: "u", IMAP_PASSWORD: "p" };
	const fake = server();
	const h = (env) => host(fake, bucket(), [], env);
	const config = await connector.configure(h(base));
	assert.equal(config.port, 993);
	assert.equal(config.mailbox, "INBOX");
	assert.equal((await connector.configure(h({ ...base, IMAP_SECURITY: "starttls" }))).port, 143);
	assert.equal((await connector.configure(h({ ...base, IMAP_MAILBOX: "Mail" }))).mailbox, "Mail");
	await assert.rejects(connector.configure(h({})), /Set IMAP_HOST/);
	await assert.rejects(connector.configure(h({ ...base, IMAP_SECURITY: "x" })), /IMAP_SECURITY must be/);
	await assert.rejects(connector.configure(h({ ...base, IMAP_PORT: "0" })), /not a valid port/);
});

test("connector cannot send, and reports configuration through queries and receiving.view", async () => {
	assert.equal(connector.provider, "imap");
	await assert.rejects(connector.send(), /only receives mail/);
	assert.equal(await connector.queries.configured({ env: { IMAP_HOST: "h", IMAP_USER: "u" } }), false);
	assert.equal(await connector.queries.configured({ env: { IMAP_HOST: "h", IMAP_USER: "u", IMAP_PASSWORD: "p" } }), true);
	const ok = await connector.receiving.view(host(server(), bucket(), [], { IMAP_HOST: "imap.test", IMAP_USER: "u", IMAP_PASSWORD: "p" }));
	assert.deepEqual(ok, { ok: true, mailbox: "All folders", host: "imap.test" });
	const bad = await connector.receiving.view(host(server({ loginOk: false }), bucket(), [], { IMAP_HOST: "imap.test", IMAP_USER: "u", IMAP_PASSWORD: "p" }));
	assert.equal(bad.ok, false);
	assert.match(bad.error, /LOGIN failed/);
	assert.equal(await connector.receiving.presence(), false);
});
