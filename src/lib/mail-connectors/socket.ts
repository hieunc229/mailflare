import type { MailSocket, MailSocketOptions } from "@mailflare/plugin-sdk/mail";
import { isOffWorkers } from "@/lib/runtime";

const CONNECT_TIMEOUT_MS = 15_000;

type WorkerSocket = {
	readable: ReadableStream<Uint8Array>;
	writable: WritableStream<Uint8Array>;
	opened: Promise<unknown>;
	close(): Promise<void>;
	startTls(): WorkerSocket;
};

/** Loaded by name so no bundler follows it: `cloudflare:sockets` exists only on Workers, `node:*` only on Node. */
const load = (name: string): Promise<unknown> => import(/* webpackIgnore: true */ /* @vite-ignore */ name);

function wrapWorker(socket: WorkerSocket): MailSocket {
	return {
		readable: socket.readable,
		writable: socket.writable,
		startTls: () => wrapWorker(socket.startTls()),
		close: async () => {
			try {
				await socket.close();
			} catch {
				// Already closed by the server.
			}
		},
	};
}

async function openWorkerSocket(options: MailSocketOptions): Promise<MailSocket> {
	const { connect } = (await load("cloudflare:sockets")) as { connect: (address: { hostname: string; port: number }, options: { secureTransport: "on" | "off" | "starttls"; allowHalfOpen: boolean }) => WorkerSocket };
	const socket = connect({ hostname: options.hostname, port: options.port }, { secureTransport: options.tls, allowHalfOpen: false });
	await socket.opened;
	return wrapWorker(socket);
}

type NodeSocket = {
	once(event: string, listener: (...args: unknown[]) => void): NodeSocket;
	setTimeout(ms: number): NodeSocket;
	destroy(): void;
	end(): void;
};

function wrapNode(socket: NodeSocket, hostname: string, tls: { connect(options: object): NodeSocket }, streams: { Readable: { toWeb(socket: unknown): unknown }; Writable: { toWeb(socket: unknown): unknown } }): MailSocket {
	return {
		readable: streams.Readable.toWeb(socket) as ReadableStream<Uint8Array>,
		writable: streams.Writable.toWeb(socket) as WritableStream<Uint8Array>,
		startTls: () => wrapNode(tls.connect({ socket, servername: hostname }), hostname, tls, streams),
		close: async () => {
			socket.destroy();
		},
	};
}

async function openNodeSocket(options: MailSocketOptions): Promise<MailSocket> {
	const [net, tls, streams] = (await Promise.all([load("node:net"), load("node:tls"), load("node:stream")])) as [
		{ connect(options: object): NodeSocket },
		{ connect(options: object): NodeSocket },
		{ Readable: { toWeb(socket: unknown): unknown }; Writable: { toWeb(socket: unknown): unknown } },
	];
	const secure = options.tls === "on";
	const socket = (secure ? tls : net).connect({ host: options.hostname, port: options.port, ...(secure ? { servername: options.hostname } : {}) });
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => {
			socket.destroy();
			reject(new Error(`Could not connect to ${options.hostname}:${options.port} within ${CONNECT_TIMEOUT_MS / 1000} seconds`));
		}, CONNECT_TIMEOUT_MS);
		socket.once(secure ? "secureConnect" : "connect", () => {
			clearTimeout(timer);
			resolve();
		});
		socket.once("error", (error) => {
			clearTimeout(timer);
			reject(error instanceof Error ? error : new Error(String(error)));
		});
	});
	return wrapNode(socket, options.hostname, tls, streams);
}

/** A TCP connection for a mail connector: the Worker's own sockets, or Node's when self-hosted or on Vercel. */
export function openMailSocket(env: Pick<CloudflareEnv, "MAILFLARE_RUNTIME">, options: MailSocketOptions): Promise<MailSocket> {
	return isOffWorkers(env) ? openNodeSocket(options) : openWorkerSocket(options);
}
