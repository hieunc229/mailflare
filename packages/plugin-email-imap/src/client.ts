import type { MailSocket } from "@mailflare/plugin-sdk/mail";

const TIMEOUT_MS = 60_000;
const MAX_LINE = 1024 * 1024;
export const MAX_MESSAGE_BYTES = 25 * 1024 * 1024;

export type ImapSecurity = "tls" | "starttls" | "none";

export type ImapConfig = {
	hostname: string;
	port: number;
	security: ImapSecurity;
	username: string;
	password: string;
	mailbox: string;
	connect(options: { hostname: string; port: number; tls: "on" | "starttls" | "off" }): Promise<MailSocket>;
};

export const quote = (value: string) => `"${value.replace(/[\r\n]+/g, "").replace(/(["\\])/g, "\\$1")}"`;

/** One IMAP session: tagged commands, untagged lines collected per command, and `{n}` literals read as bytes. */
export class ImapSession {
	private reader: ReadableStreamDefaultReader<Uint8Array>;
	private writer: WritableStreamDefaultWriter<Uint8Array>;
	private buffer = new Uint8Array(0);
	private tag = 0;
	private encoder = new TextEncoder();
	private decoder = new TextDecoder();

	constructor(private socket: MailSocket) {
		this.reader = socket.readable.getReader();
		this.writer = socket.writable.getWriter();
	}

	upgrade(): void {
		this.reader.releaseLock();
		this.writer.releaseLock();
		this.socket = this.socket.startTls();
		this.reader = this.socket.readable.getReader();
		this.writer = this.socket.writable.getWriter();
		this.buffer = new Uint8Array(0);
	}

	close(): Promise<void> {
		return this.socket.close();
	}

	private async fill(): Promise<void> {
		const result = await Promise.race([
			this.reader.read(),
			new Promise<never>((_, reject) => setTimeout(() => reject(new Error("The IMAP server did not answer in time")), TIMEOUT_MS)),
		]);
		if (result.done) throw new Error("The IMAP server closed the connection");
		const joined = new Uint8Array(this.buffer.length + result.value.length);
		joined.set(this.buffer);
		joined.set(result.value, this.buffer.length);
		this.buffer = joined;
	}

	async readLine(): Promise<string> {
		let from = 0;
		while (true) {
			for (let index = from; index < this.buffer.length - 1; index += 1) {
				if (this.buffer[index] === 13 && this.buffer[index + 1] === 10) {
					const line = this.decoder.decode(this.buffer.subarray(0, index));
					this.buffer = this.buffer.subarray(index + 2);
					return line;
				}
			}
			from = Math.max(0, this.buffer.length - 1);
			if (this.buffer.length > MAX_LINE) throw new Error("The IMAP server sent a line that is too long");
			await this.fill();
		}
	}

	async readBytes(length: number): Promise<Uint8Array> {
		if (length > MAX_MESSAGE_BYTES) throw new Error("The IMAP server sent a message that is too large");
		while (this.buffer.length < length) await this.fill();
		const bytes = this.buffer.slice(0, length);
		this.buffer = this.buffer.subarray(length);
		return bytes;
	}

	async write(text: string): Promise<void> {
		await this.writer.write(this.encoder.encode(text));
	}

	async greeting(): Promise<void> {
		if (!(await this.readLine()).startsWith("* OK")) throw new Error("The IMAP server did not send an OK greeting");
	}

	/**
	 * Sends a command and returns the untagged lines. A line that ends in `{n}` is followed by n bytes; those go to
	 * `onLiteral` with the line, so a message body never becomes a string.
	 */
	async command(text: string, onLiteral?: (line: string, bytes: Uint8Array) => void): Promise<string[]> {
		const tag = `A${++this.tag}`;
		await this.write(`${tag} ${text}\r\n`);
		const lines: string[] = [];
		while (true) {
			const line = await this.readLine();
			if (line.startsWith(`${tag} `)) {
				if (!/^\S+ OK\b/i.test(line)) throw new Error(`IMAP ${text.split(" ")[0]} failed: ${line.slice(tag.length + 1)}`);
				return lines;
			}
			const literal = line.match(/\{(\d+)\}$/);
			if (literal && onLiteral) {
				onLiteral(line, await this.readBytes(Number(literal[1])));
				// The rest of the response line (closing parenthesis) follows the literal.
				lines.push(await this.readLine());
			} else lines.push(line);
		}
	}
}

export async function openImap(config: ImapConfig): Promise<{ session: ImapSession; uidValidity: number; uidNext: number }> {
	const socket = await config.connect({ hostname: config.hostname, port: config.port, tls: config.security === "tls" ? "on" : config.security === "starttls" ? "starttls" : "off" });
	const session = new ImapSession(socket);
	try {
		await session.greeting();
		if (config.security === "starttls") {
			await session.command("STARTTLS");
			session.upgrade();
		}
		if (config.security === "none") throw new Error("Refusing to send the IMAP password without TLS. Set IMAP_SECURITY to tls or starttls.");
		await session.command(`LOGIN ${quote(config.username)} ${quote(config.password)}`);
		const selected = await session.command(`EXAMINE ${quote(config.mailbox)}`);
		const read = (name: string) => Number(selected.map((line) => line.match(new RegExp(`\\[${name} (\\d+)\\]`, "i"))?.[1]).find(Boolean) ?? 0);
		return { session, uidValidity: read("UIDVALIDITY"), uidNext: read("UIDNEXT") };
	} catch (error) {
		await session.close();
		throw error;
	}
}
