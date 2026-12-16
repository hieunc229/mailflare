# Mail service, database, file storage

Each is a plugin that Mailflare finds by itself. Nothing in Mailflare's own files changes: the person lists it in `mailflare.config.json` and it works.

Read the SDK types first, they are the truth: `src/plugins/sdk/mail-types.d.ts`, `src/plugins/sdk/types.d.ts` (database), `src/plugins/sdk/platform-types.d.ts` (storage). Use the service's current official docs for addresses, limits and signatures.

Package, manifest and `definePlugin` are as in build.md. Differences below.

## A mail service

Simplest example: `packages/plugin-email-smtp`. With webhooks and DNS: `packages/plugin-email-resend`.

- `kind` is `provider`, `sends: true` when it sends, `uses: { "app-email": "^1.0.0" }`.
- Provider id = the plugin id without `email-` (`email-example` gives `example`). Set `"provider": "example"` in the manifest to use another one. It is saved on each domain, so it never changes.
- `exports` has `"./mail": "./src/mail.ts"`.

`src/mail.ts`:

```ts
import { defineMailConnector } from "@mailflare/plugin-sdk/mail";

export default defineMailConnector<{ apiKey: string }>({
	provider: "example",
	name: "Example Mail",
	description: "Send and receive through Example Mail.",
	sends: true,
	receives: true,
	env: ["EXAMPLE_API_KEY"],
	settings: [],
	configure: async (host) => {
		const apiKey = host.env.EXAMPLE_API_KEY?.trim();
		if (!apiKey) throw new Error("Set EXAMPLE_API_KEY to send through Example Mail.");
		return { apiKey };
	},
	send: async (config, message) => {
		// Call the service. Return the Message-ID replies will carry.
		return { messageId: "<id@example.test>" };
	},
	sending: {
		remove: async () => undefined,
		check: async (host, domain) => ({ ok: true, detail: "Example Mail accepts this domain" }),
	},
	receiving: {
		setup: async (host, domain, origin) => undefined, // DNS, webhook: origin is this installation's address
		check: async (host, domain) => ({ ok: true }),
		view: async () => null,
		presence: async () => null,
		remove: async () => undefined,
	},
	routes: {
		// POST /api/inbound/example  (public: verify the signature yourself)
		inbound: async (host, { request }) => {
			// read the mail, then host.intake({ from, recipients, raw })
			return new Response("ok");
		},
		// POST /api/provider-events/example  (bounces and complaints, verify the signature)
		events: async () => new Response("ok"),
	},
	queries: {},
});
```

What shows up by itself:

- The service is in both provider lists on the Domains page, with its name and description, plus a "Set up" button and a check line (from `check`, else from `configure` or `presence`).
- `/api/inbound/example` and `/api/provider-events/example` reach `routes.inbound` and `routes.events`.
- Settings go in environment variables only (`env`). A plugin cannot add columns to Mailflare's tables.
- Left out on purpose: `sends: false` for receive-only, `receives: false` for send-only, `dns: false` when receiving does not touch DNS (core then skips the MX conflict check).
- Ask for the service's own docs on webhook signatures. Never accept an unsigned inbound call.

Tell the person: add `"<owner>/coworkinc-email-example": "1.0.0"` to `mailflare.config.json`, set the variables, redeploy, then pick the service on the Domains page.

## A database

Examples: `packages/plugin-db-neon` (library only), `packages/plugin-db-postgres` (own executor).

- `kind` is `database`, manifest has `"driver": "example"`.
- `exports` has `"./driver": "./src/driver.ts"`. The npm library goes in `dependencies`.
- The database must speak SQLite, PostgreSQL or MySQL. Its dialect comes from the `DATABASE_URL` start (`postgres://`, `mysql://`, `libsql://`, `file:`). Other address starts: set `MAILFLARE_DB_DIALECT` to `sqlite`, `postgres` or `mysql`.

`src/driver.ts`:

```ts
import { defineDatabaseDriver, lazyExecutor, normalizeParam, type DatabaseOpenOptions, type SqlExecutor } from "@mailflare/plugin-sdk";

export default defineDatabaseDriver({
	driver: "example",
	load: () => import("example-db"),
	open: (options: DatabaseOpenOptions, library): SqlExecutor =>
		lazyExecutor("postgres", async () => {
			const client = await (library as any).connect(options.url);
			return {
				dialect: "postgres",
				async query(text, values, mode) {
					const result = await client.query(text, values.map(normalizeParam), { rows: mode === "array" ? "array" : "object" });
					return { rows: result.rows, affectedRows: result.rowCount ?? 0 };
				},
			};
		}),
});
```

- Placeholders: PostgreSQL gets `$1`, MySQL and SQLite get `?`. Numbers must come back as numbers (not strings), booleans as booleans.
- The person sets `DATABASE_DRIVER=example` and `DATABASE_URL`, lists the plugin in `mailflare.config.json`, and redeploys.
- Test it against a real database: `npm run db:smoke -- <DATABASE_URL> example` (with `MAILFLARE_DB_DIALECT` set to the dialect). This runs migrations and query shapes. Say if you could not run it.

## File storage

Example: `packages/plugin-storage-r2`.

- `kind` is `provider`. `exports` has `"./platform": "./src/platform.ts"`.
- `open(env)` returns an object with the R2 bucket calls Mailflare uses: `get` (with `range`), `head`, `put`, `delete` (one key or several), `list` (`prefix`, `cursor`, `limit`), and the multipart calls. `src/lib/storage/b2-bucket.ts` is the smallest full example: copy its shape.

`src/platform.ts`:

```ts
import { defineStorageConnector } from "@mailflare/plugin-sdk/platform";

export default defineStorageConnector({
	id: "example",
	name: "Example Storage",
	configured: (env) => !!env.EXAMPLE_BUCKET,
	problem: (env) => (env.EXAMPLE_BUCKET && !env.EXAMPLE_KEY ? "EXAMPLE_KEY is missing." : null),
	open: (env) => (env.EXAMPLE_BUCKET ? new ExampleBucket(env) : null),
});
```

- `MAILFLARE_STORAGE=example` makes it the only storage used, ahead of everything (`B2_*` and `S3_*` included). If it is not set up, Mailflare stops with an error that names it; it never falls back.
- With `MAILFLARE_STORAGE` unset, it is used when `configured(env)` is true, but Backblaze B2 and AWS S3 (`B2_*`, `S3_*`) come first.
- Test it with `POST /api/v1/storage` (admin key with scope `storage`): it writes, reads and deletes a small object.
