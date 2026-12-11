import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "mailflare-reservations-"));
after(() => rmSync(dir, { recursive: true, force: true }));
await build({
	entryPoints: { res: join(root, "packages/plugin-app-booking/src/system/lib/booking/reservations.ts") }, outdir: dir, outExtension: { ".js": ".mjs" }, bundle: true, platform: "node", format: "esm", logLevel: "silent",
	alias: { "@": join(root, "src") }, external: ["better-sqlite3", "pg", "postgres", "mysql2", "@neondatabase/serverless", "@planetscale/database", "@libsql/client", "@electric-sql/pglite", "bun:sqlite", "cloudflare:workers"],
	plugins: [{ name: "db", setup(b) {
		b.onResolve({ filter: /^@\/db$/ }, () => ({ path: "db", namespace: "mock" }));
		b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ loader: "js", contents: `export function getDb() { return globalThis.__db; }` }));
	} }],
});
const { claimReservation, releaseReservation, cancelReservation, listReservations, reservationBusyChecker } = await import(pathToFileURL(join(dir, "res.mjs")).href);

const { migrations } = JSON.parse(readFileSync(join(root, "src/lib/migrations/bundle.json"), "utf8"));
const sqlite = new Database(":memory:");
for (const migration of migrations) for (const statement of migration.statements) sqlite.exec(statement);
// Booking's own migration, as the plugin runner applies it.
for (const statement of readFileSync(join(root, "packages/plugin-app-booking/migrations/sqlite/0001_bookings.sql"), "utf8").split("--> statement-breakpoint")) sqlite.exec(statement);
const orm = drizzle(sqlite);
// Promise-returning, like D1; select goes through drizzle so the code under test uses its real query builder.
const realRun = orm.run.bind(orm);
globalThis.__db = Object.assign(orm, { run: async (query) => ({ meta: { changes: realRun(query).changes } }) });
for (const id of ["h1", "h2"]) sqlite.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, 'H', 'x', 'user', 1)").run(id, `${id}@one.test`);
sqlite.prepare("INSERT INTO booking_events (id, user_id, name, duration_minutes, created_at, updated_at) VALUES ('ev1', 'h1', 'Intro', 30, 1, 1)").run();

const event = { id: "ev1", name: "Intro", hostIds: ["h1"] };
const pair = { id: "ev1", name: "Intro", hostIds: ["h1", "h2"] };
const guest = { name: "G", email: "g@x.test" };
const A = ["2030-05-06T09:00:00.000Z", "2030-05-06T09:30:00.000Z"];
const overlapping = ["2030-05-06T09:15:00.000Z", "2030-05-06T09:45:00.000Z"];
const later = ["2030-05-06T09:30:00.000Z", "2030-05-06T10:00:00.000Z"];

test("two guests racing for the same time: exactly one wins", async () => {
	const results = await Promise.all([claimReservation({}, event, guest, ...A), claimReservation({}, event, { ...guest, name: "H" }, ...A)]);
	assert.equal(results.filter(Boolean).length, 1);
	assert.equal(sqlite.prepare("SELECT count(*) AS n FROM bookings").get().n, 1);
});

test("an overlapping time is refused, the next free time is not", async () => {
	assert.equal(await claimReservation({}, event, guest, ...overlapping), null);
	assert.ok(await claimReservation({}, event, guest, ...later));
});

test("a booking with two hosts blocks both, and a busy second host stops it with no row written", async () => {
	sqlite.exec("DELETE FROM bookings");
	const start = ["2030-06-01T09:00:00.000Z", "2030-06-01T09:30:00.000Z"];
	assert.ok(await claimReservation({}, { ...event, hostIds: ["h2"] }, guest, ...start));
	assert.equal(await claimReservation({}, pair, guest, ...start), null);
	assert.equal(sqlite.prepare("SELECT count(*) AS n FROM bookings WHERE host_id = 'h1'").get().n, 0);
	assert.ok(await claimReservation({}, pair, guest, "2030-06-01T10:00:00.000Z", "2030-06-01T10:30:00.000Z"));
	assert.equal(sqlite.prepare("SELECT count(*) AS n FROM bookings WHERE host_id IN ('h1','h2') AND starts_at = ?").get(Math.floor(Date.parse("2030-06-01T10:00:00Z") / 1000)).n, 2);
});

test("giving a claim back and cancelling both free the time", async () => {
	sqlite.exec("DELETE FROM bookings");
	const group = await claimReservation({}, event, guest, ...A);
	assert.ok(group);
	await releaseReservation({}, group);
	const again = await claimReservation({}, event, guest, ...A);
	assert.ok(again);
	const [row] = await listReservations({}, "h1");
	assert.equal(await cancelReservation({}, "h2", row.id), null, "not the host's booking");
	assert.ok(await cancelReservation({}, "h1", row.id));
	assert.equal(await cancelReservation({}, "h1", row.id), null, "already cancelled");
	assert.ok(await claimReservation({}, event, guest, ...A));
});

test("the busy checker sees confirmed bookings only", async () => {
	sqlite.exec("DELETE FROM bookings");
	const group = await claimReservation({}, event, guest, ...A);
	const busy = await reservationBusyChecker({}, ["h1"], new Date("2030-05-06T00:00:00Z"), new Date("2030-05-07T00:00:00Z"));
	assert.equal(busy(new Date(A[0]), new Date(A[1])), true);
	assert.equal(busy(new Date(later[0]), new Date(later[1])), false);
	await releaseReservation({}, group);
});
