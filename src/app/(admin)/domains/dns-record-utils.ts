import type { DnsTableRecord } from "./types";

export function isRootName(name: string, hostname: string): boolean {
	const value = name.replace(/\.$/, "").toLowerCase();
	return value === "" || value === "@" || value === hostname.toLowerCase();
}

/** By type, then name, with the root first. */
export function sortDnsRecords(records: DnsTableRecord[], hostname: string): DnsTableRecord[] {
	const key = (name: string) => (isRootName(name, hostname) ? "" : name);
	return [...records].sort((a, b) => a.type.localeCompare(b.type) || key(a.name).localeCompare(key(b.name)));
}

/** Splits an MX content such as "10 mail.example.com" into its priority and host. */
export function toDnsTableRecord(record: { type?: string; name?: string; content?: string; priority?: number }): DnsTableRecord {
	const content = record.content ?? "";
	const match = record.type === "MX" ? /^(\d+)\s+(.+)$/.exec(content) : null;
	return {
		type: record.type ?? "",
		name: record.name ?? "",
		value: match ? match[2] : content,
		priority: record.priority ?? (match ? Number(match[1]) : null),
	};
}
