import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { getDatabaseConfig, withDatabase } from "@/db/with-database";
import { withStorage } from "@/lib/storage";
import { storageStartupProblem } from "@/lib/storage/b2-config";
import { openFileBucket } from "./file-bucket";
import { mailerConfigFromEnv, openMailer, type Mailer } from "./mailer";
import { openAssets, openRateLimiter } from "./misc";
import { openQueue, type InProcessQueue } from "./queue";
import { RealtimeHubRegistry } from "./realtime";
import { openSqliteDatabase, type SqliteDatabase } from "./sqlite-database";
import type { NodeRuntime } from "./types";

function optional(name: string): string | undefined {
	const value = process.env[name]?.trim();
	return value || undefined;
}

/**
 * Assemble a `CloudflareEnv` for the Node runtime from environment variables
 * and local resources. Everything the app reaches through `getEnv()` is here,
 * so application code does not know which platform it runs on.
 */
export function createNodeRuntime(): NodeRuntime {
	// Files under /data/blobs would silently take mail meant for the bucket, so refuse to start.
	const storageProblem = storageStartupProblem({
		MAILFLARE_RUNTIME: "node",
		B2_KEY_ID: optional("B2_KEY_ID"), B2_APPLICATION_KEY: optional("B2_APPLICATION_KEY"), B2_BUCKET: optional("B2_BUCKET"), B2_ENDPOINT: optional("B2_ENDPOINT"),
		S3_BUCKET: optional("S3_BUCKET"), S3_REGION: optional("S3_REGION"), S3_ENDPOINT: optional("S3_ENDPOINT"), S3_FORCE_PATH_STYLE: optional("S3_FORCE_PATH_STYLE"),
		S3_ACCESS_KEY_ID: optional("S3_ACCESS_KEY_ID"), S3_SECRET_ACCESS_KEY: optional("S3_SECRET_ACCESS_KEY"),
	});
	if (storageProblem) throw new Error(`Mailflare cannot start: ${storageProblem}`);
	const dataDir = resolve(optional("DATA_DIR") ?? "./data");
	mkdirSync(join(dataDir, "blobs"), { recursive: true });

	// DATABASE_URL moves the data to PostgreSQL, MySQL or libSQL; otherwise it lives in a local SQLite file.
	const database = getDatabaseConfig({}).driver === "d1" ? openSqliteDatabase(join(dataDir, "mailflare.sqlite")) : undefined;
	const bucket = openFileBucket(join(dataDir, "blobs"));
	const mailer = openMailer(mailerConfigFromEnv());
	const inboundQueue = openQueue("mailflare-inbound");
	const outboundQueue = openQueue("mailflare-outbound");
	const agentQueue = openQueue("mailflare-agent");
	const realtime = new RealtimeHubRegistry();
	const publicDir = resolve(optional("PUBLIC_DIR") ?? "./public");

	const env = {
		DB: database,
		BUCKET: bucket,
		EMAIL: mailer,
		INBOUND_QUEUE: inboundQueue,
		OUTBOUND_QUEUE: outboundQueue,
		AGENT_QUEUE: agentQueue,
		AI_MODEL: optional("AI_MODEL"),
		AI_BASE_URL: optional("AI_BASE_URL"),
		AI_API_KEY: optional("AI_API_KEY"),
		MCP_ENCRYPTION_KEY: optional("MCP_ENCRYPTION_KEY"),
		REALTIME: realtime.namespace(),
		ASSETS: openAssets(publicDir),
		IMAGES: undefined as unknown as CloudflareEnv["IMAGES"],
		WORKER_SELF_REFERENCE: undefined as unknown as CloudflareEnv["WORKER_SELF_REFERENCE"],
		LOGIN_RATE_LIMIT: openRateLimiter(20, 60),
		DEVICE_LOGIN_RATE_LIMIT: openRateLimiter(10, 60),
		DAV_RATE_LIMIT: openRateLimiter(600, 60),
		AGENT_RATE_LIMIT: openRateLimiter(120, 60),
		B2_KEY_ID: optional("B2_KEY_ID"),
		B2_APPLICATION_KEY: optional("B2_APPLICATION_KEY"),
		B2_BUCKET: optional("B2_BUCKET"),
		B2_ENDPOINT: optional("B2_ENDPOINT"),
		S3_BUCKET: optional("S3_BUCKET"),
		// Raw: getS3Config falls back to AWS_* only when S3_ENDPOINT is unset.
		S3_REGION: optional("S3_REGION"),
		S3_ENDPOINT: optional("S3_ENDPOINT"),
		S3_FORCE_PATH_STYLE: optional("S3_FORCE_PATH_STYLE"),
		S3_ACCESS_KEY_ID: optional("S3_ACCESS_KEY_ID"),
		S3_SECRET_ACCESS_KEY: optional("S3_SECRET_ACCESS_KEY"),
		CF_TOKEN: optional("CF_TOKEN"),
		CF_API_KEY: optional("CF_API_KEY"),
		CF_EMAIL: optional("CF_EMAIL"),
		CF_EMAIL_WORKER_NAME: optional("CF_EMAIL_WORKER_NAME"),
		TURNSTILE_SECRET_KEY: optional("TURNSTILE_SECRET_KEY"),
		GITHUB_UPDATE_TOKEN: optional("GITHUB_UPDATE_TOKEN"),
		GITHUB_UPDATE_REF: optional("GITHUB_UPDATE_REF"),
		GITHUB_UPDATE_REPO: optional("GITHUB_UPDATE_REPO"),
		// Marks the runtime for the few places that must behave differently.
		MAILFLARE_RUNTIME: "node",
		APP_URL: optional("APP_URL")?.replace(/\/$/, ""),
		// Whether a reverse proxy sits in front: its x-forwarded-proto is then trusted (server/index.ts).
		TRUST_PROXY: optional("TRUST_PROXY"),
		INBOUND_WEBHOOK_SECRET: optional("INBOUND_WEBHOOK_SECRET"),
		// Resend provider settings (src/lib/email/outbound-provider.ts, resend-api.ts): the key fallback and a
		// Resend-compatible API, read from env on Workers and passed through here for the Node runtime.
		RESEND_BASE_URL: optional("RESEND_BASE_URL"),
		RESEND_CUSTOM_MESSAGE_ID: optional("RESEND_CUSTOM_MESSAGE_ID"),
		RESEND_OMIT_HEADERS: optional("RESEND_OMIT_HEADERS"),
		VAPID_PUBLIC_KEY: optional("VAPID_PUBLIC_KEY"),
		VAPID_PRIVATE_KEY: optional("VAPID_PRIVATE_KEY"),
		VAPID_SUBJECT: optional("VAPID_SUBJECT"),
		// Documented in .env.docker.example / docs/self-hosting.md and read from env by the app. Without
		// them here they never reached the code (INBOUND_REQUIRE_SIGNED_HEADERS=1 stayed off).
		INBOUND_REQUIRE_SIGNED_HEADERS: optional("INBOUND_REQUIRE_SIGNED_HEADERS"),
		RESEND_API_KEY: optional("RESEND_API_KEY"),
		AWS_ACCESS_KEY_ID: optional("AWS_ACCESS_KEY_ID"),
		AWS_SECRET_ACCESS_KEY: optional("AWS_SECRET_ACCESS_KEY"),
		AWS_REGION: optional("AWS_REGION"),
		AWS_DEFAULT_REGION: optional("AWS_DEFAULT_REGION"),
		CF_ACCOUNT_ID: optional("CF_ACCOUNT_ID"),
		SPAMHAUS_DQS_KEY: optional("SPAMHAUS_DQS_KEY"),
		ABUSECH_AUTH_KEY: optional("ABUSECH_AUTH_KEY"),
		SPAM_DOMAIN_AGE_CHECK: optional("SPAM_DOMAIN_AGE_CHECK"),
		APNS_KEY_ID: optional("APNS_KEY_ID"),
		APNS_TEAM_ID: optional("APNS_TEAM_ID"),
		APNS_PRIVATE_KEY: optional("APNS_PRIVATE_KEY"),
		APNS_RELAY_URL: optional("APNS_RELAY_URL"),
	} as unknown as CloudflareEnv;
	const storageEnv = withDatabase(withStorage(env));
	realtime.bindEnv(storageEnv);

	return {
		env: storageEnv,
		dataDir,
		database: database as unknown as SqliteDatabase | undefined,
		mailer: mailer as unknown as Mailer,
		inboundQueue: inboundQueue as unknown as InProcessQueue,
		outboundQueue: outboundQueue as unknown as InProcessQueue,
		agentQueue: agentQueue as unknown as InProcessQueue,
		realtime,
	};
}
