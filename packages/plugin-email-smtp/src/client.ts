import type { MailSocket } from "@mailflare/plugin-sdk/mail";

const TIMEOUT_MS = 60_000;
const MAX_LINE = 64 * 1024;

export type SmtpSecurity = "tls" | "starttls" | "none";

export type SmtpConfig = {
	hostname: string;
	port: number;
	security: SmtpSecurity;
	username?: string;
	password?: string;
	/** Name sent in EHLO; the sending domain when known. */
	clientName: string;
	connect(options: { hostname: string; port: number; tls: "on" | "starttls" | "off" }): Promise<MailSocket>;
};

type Reply = { code: number; lines: string[] };

class Session {
	private reader: ReadableStreamDefaultReader<Uint8Array>;
	private writer: WritableStreamDefaultWriter<Uint8Array>;
	private buffer = "";
	private decoder = new TextDecoder();
	private encoder = new TextEncoder();

	constructor(private socket: MailSocket) {
		this.reader = socket.readable.getReader();
		this.writer = socket.writable.getWriter();
	}

	/** After STARTTLS the same connection continues inside TLS, so reading restarts on the new streams. */
	upgrade(): void {
		this.reader.releaseLock();
		this.writer.releaseLock();
		this.socket = this.socket.startTls();
		this.reader = this.socket.readable.getReader();
		this.writer = this.socket.writable.getWriter();
		this.buffer = "";
	}

	async close(): Promise<void> {
		await this.socket.close();
	}

	private async readLine(): Promise<string> {
		while (true) {
			const end = this.buffer.indexOf("\r\n");
			if (end >= 0) {
				const line = this.buffer.slice(0, end);
				this.buffer = this.buffer.slice(end + 2);
				return line;
			}
			if (this.buffer.length > MAX_LINE) throw new Error("The SMTP server sent a line that is too long");
			const result = await Promise.race([
				this.reader.read(),
				new Promise<never>((_, reject) => setTimeout(() => reject(new Error("The SMTP server did not answer in time")), TIMEOUT_MS)),
			]);
			if (result.done) throw new Error("The SMTP server closed the connection");
			this.buffer += this.decoder.decode(result.value, { stream: true });
		}
	}

	async reply(): Promise<Reply> {
		const lines: string[] = [];
		while (true) {
			const line = await this.readLine();
			lines.push(line.slice(4));
			if (!/^\d{3}-/.test(line)) {
				const code = Number(line.slice(0, 3));
				if (!Number.isInteger(code)) throw new Error(`Unexpected SMTP reply: ${line}`);
				return { code, lines };
			}
		}
	}

	async write(text: string): Promise<void> {
		await this.writer.write(this.encoder.encode(text));
	}

	async command(text: string, ok: number[]): Promise<Reply> {
		await this.write(`${text}\r\n`);
		return this.expect(ok, text.startsWith("AUTH") || /^[A-Za-z0-9+/=]+$/.test(text) ? "authentication" : text.split(" ")[0]);
	}

	async expect(ok: number[], what: string): Promise<Reply> {
		const reply = await this.reply();
		if (!ok.includes(reply.code)) throw new Error(`SMTP ${what} failed: ${reply.code} ${reply.lines.join(" ")}`.trim());
		return reply;
	}
}

const b64 = (value: string) => btoa(String.fromCharCode(...new TextEncoder().encode(value)));

/** Dots at the start of a line are doubled so the message cannot end the DATA early. */
const stuff = (mime: string) => mime.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");

async function open(config: SmtpConfig): Promise<Session> {
	const socket = await config.connect({ hostname: config.hostname, port: config.port, tls: config.security === "tls" ? "on" : config.security === "starttls" ? "starttls" : "off" });
	const session = new Session(socket);
	try {
		await session.expect([220], "greeting");
		let ehlo = await session.command(`EHLO ${config.clientName}`, [250]);
		if (config.security === "starttls") {
			if (!ehlo.lines.some((line) => /^STARTTLS\b/i.test(line))) throw new Error("The SMTP server does not offer STARTTLS. Use SMTP_SECURITY=none only on a network you trust.");
			await session.command("STARTTLS", [220]);
			session.upgrade();
			ehlo = await session.command(`EHLO ${config.clientName}`, [250]);
		}
		if (config.username) {
			const methods = ehlo.lines.find((line) => /^AUTH\b/i.test(line))?.toUpperCase() ?? "";
			if (config.security === "none") throw new Error("Refusing to send the SMTP password without TLS. Set SMTP_SECURITY to tls or starttls.");
			if (methods.includes("PLAIN") || !methods) await session.command(`AUTH PLAIN ${b64(`\0${config.username}\0${config.password ?? ""}`)}`, [235]);
			else if (methods.includes("LOGIN")) {
				await session.command("AUTH LOGIN", [334]);
				await session.command(b64(config.username), [334]);
				await session.command(b64(config.password ?? ""), [235]);
			} else throw new Error("The SMTP server offers no AUTH method this connector supports (PLAIN or LOGIN)");
		}
		return session;
	} catch (error) {
		await session.close();
		throw error;
	}
}

/** Connects, authenticates and quits: proves the settings work without sending anything. */
export async function checkSmtp(config: SmtpConfig): Promise<void> {
	const session = await open(config);
	try {
		await session.write("QUIT\r\n");
	} finally {
		await session.close();
	}
}

/** Sends one message to every envelope recipient. The server's reply for the queued message is returned. */
export async function sendSmtp(config: SmtpConfig, envelope: { from: string; to: string[] }, mime: string): Promise<string> {
	const session = await open(config);
	try {
		await session.command(`MAIL FROM:<${envelope.from}>`, [250]);
		for (const recipient of envelope.to) await session.command(`RCPT TO:<${recipient}>`, [250, 251]);
		await session.command("DATA", [354]);
		await session.write(`${stuff(mime)}${mime.endsWith("\n") ? "" : "\r\n"}.\r\n`);
		const done = await session.expect([250], "message delivery");
		await session.write("QUIT\r\n").catch(() => undefined);
		return done.lines.join(" ");
	} finally {
		await session.close();
	}
}
