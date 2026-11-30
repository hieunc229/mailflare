/*
 * The whole contract between Mailflare and a plugin. Plugins import types from here, never from core,
 * so a core refactor does not break them.
 */

export type Capability =
	| "storage"
	| "tables"
	| "settings"
	| "env"
	| "http"
	| "messages:read"
	| "domains:read"
	| "email:transformHtml"
	| "suppressions"
	| "license:read"
	| "realtime"
	| "queue";

export type PluginDialect = "sqlite" | "postgres" | "mysql";

export type PluginMessage = {
	id: string;
	mailboxId: string | null;
	direction: "inbound" | "outbound";
	from: string;
	to: string;
	subject: string;
	status: string;
};

export type PluginDomain = { id: string; hostname: string };

export type PluginUser = { id: string; email: string; role: "admin" | "user" };

export type PluginRow = Record<string, unknown>;

export type PluginStatement = {
	bind(...values: unknown[]): PluginStatement;
	run(): Promise<{ changes: number }>;
	first<T = PluginRow>(): Promise<T | null>;
	all<T = PluginRow>(): Promise<T[]>;
};

export type PluginRecord<T = unknown> = { id: string; data: T; key: string | null; sort: number | null };

export type PluginStorage = {
	get<T = unknown>(collection: string, id: string): Promise<PluginRecord<T> | null>;
	put(collection: string, id: string, data: unknown, index?: { key?: string | null; sort?: number | null }): Promise<void>;
	delete(collection: string, id: string): Promise<void>;
	/** Newest `sort` first; at most 500 rows. */
	list<T = unknown>(collection: string, options?: { key?: string; limit?: number }): Promise<PluginRecord<T>[]>;
};

export type PluginSettingField = { type: "string" | "number" | "boolean" | "secret"; label: string; default?: string | number | boolean };

export type PluginSettings = {
	get(): Promise<Record<string, unknown>>;
	/** `null` removes a value. Secret fields are encrypted when the installation has an encryption key. */
	set(patch: Record<string, unknown>): Promise<void>;
};

export type PluginLicense = Readonly<{ licensed: boolean; plan: string | null; features: readonly string[] }>;

/** What a plugin can reach. A member exists only when its capability is declared. */
export type PluginContext = {
	pluginId: string;
	log: (message: string, detail?: unknown) => void;
	storage?: PluginStorage;
	/** SQL on the plugin's own declared tables only. Must run on SQLite, PostgreSQL and MySQL. */
	db?: { dialect: PluginDialect; prepare(sql: string): PluginStatement };
	settings?: PluginSettings;
	/** The declared environment variables, read only. */
	env?: Readonly<Record<string, string | undefined>>;
	http?: { fetch: (input: string, init?: RequestInit) => Promise<Response> };
	messages?: {
		get(messageId: string): Promise<PluginMessage | null>;
		/** The message when this user may read it (mailbox access and draft privacy applied by core). */
		getForUser(userId: string, messageId: string): Promise<PluginMessage | null>;
	};
	domains?: {
		get(id: string): Promise<PluginDomain | null>;
		getByHostname(hostname: string): Promise<PluginDomain | null>;
		getForUser(userId: string, id: string): Promise<PluginDomain | null>;
	};
	suppressions?: { record(entry: { domainId: string; email: string; reason: "bounce" | "complaint"; detail?: string }): Promise<void> };
	license?: { read(): Promise<PluginLicense> };
	realtime?: { notify(userId: string, event: { type: string; data?: unknown }): Promise<void> };
	queue?: { enqueue(job: string, payload: unknown, options?: { delaySeconds?: number }): Promise<void> };
};

export type BeforeDeliverEvent = {
	messageId: string;
	from: string;
	to: string;
	subject: string;
	html: string | undefined;
	/** This plugin's own options, chosen in the composer or passed to the send API. */
	options: Record<string, unknown>;
	/** Origin of the request that composed the message, when there was one. */
	publicOrigin: string | undefined;
};

export type DecorateListEvent = { userId: string; messages: { id: string; direction: "inbound" | "outbound" }[] };

export type HookEvents = {
	/** May only replace the HTML handed to the provider; the stored copy is never changed. */
	"email:beforeDeliver": { event: BeforeDeliverEvent; result: { html?: string } | void };
	"email:afterDeliver": { event: { messageId: string; from: string; to: string }; result: void };
	"message:afterReceive": { event: { messageId: string; mailboxId: string }; result: void };
	/** Extra fields per message id; core files them under `message.plugins[pluginId]`. */
	"messages:decorateList": { event: DecorateListEvent; result: Record<string, Record<string, unknown>> | void };
	cron: { event: { now: Date; schedule: "frequent" | "daily" }; result: void };
	"queue:job": { event: { job: string; payload: unknown }; result: void };
	"plugin:install": { event: Record<string, never>; result: void };
	"plugin:uninstall": { event: Record<string, never>; result: void };
	"plugin:enable": { event: Record<string, never>; result: void };
	"plugin:disable": { event: Record<string, never>; result: void };
};

export type HookName = keyof HookEvents;

export type HookDefinition<K extends HookName> = {
	handler: (event: HookEvents[K]["event"], ctx: PluginContext) => HookEvents[K]["result"] | Promise<HookEvents[K]["result"]>;
	/** Higher runs first. Default 100. */
	priority?: number;
	/** Milliseconds. Default 2000, at most 30000. */
	timeout?: number;
};

export type PluginHooks = { [K in HookName]?: HookDefinition<K> };

export type PluginRouteRequest = {
	request: Request;
	params: Record<string, string>;
	/** Null only on public routes. */
	user: PluginUser | null;
};

export type PluginRoute = {
	/** Relative to `/api/plugins/<id>/`; `:name` matches one segment. */
	path: string;
	method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
	/** Routes need a session or an API key with the `plugins` scope unless declared public. */
	public?: boolean;
	/** Public routes only: requests per minute per client address. Default 120. */
	rateLimit?: number;
	/** Extra permission core checks before the handler runs. */
	permission?: "domains" | "primary";
	handler: (input: PluginRouteRequest, ctx: PluginContext) => Response | Promise<Response>;
};

export type PluginMigration = { name: string; statements: string[] };

export type PluginDefinition = {
	id: string;
	version: string;
	/** Compatible core versions, for example ">=0.5.0 <1.0.0". */
	mailflare: string;
	name: string;
	description?: string;
	requires?: string[];
	capabilities: Capability[];
	/** Tables reachable through `ctx.db`. */
	tables?: string[];
	/** Environment variables reachable through `ctx.env`. */
	env?: string[];
	/** Hosts reachable through `ctx.http.fetch`; `*.example.com` matches subdomains. */
	allowedHosts?: string[];
	migrations?: Partial<Record<PluginDialect, PluginMigration[]>>;
	hooks?: PluginHooks;
	routes?: PluginRoute[];
	settingsSchema?: Record<string, PluginSettingField>;
};

export type DatabaseDriverConnector = { driver: string; load: () => Promise<unknown> };
