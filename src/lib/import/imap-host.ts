import { queryDns } from "@/lib/dns-query";
import { isForbiddenHostname, isPublicAddress } from "@/lib/remote-images/fetch";

/** Text-level check of the host. `assertImapHostResolvesPublic` checks what a name resolves to. */
export function assertSafeImapHost(host: string): void {
	const value = host.trim().toLowerCase().replace(/\.$/, "");
	if (!value) throw new Error("IMAP host is not allowed");
	const address = value.replace(/^\[(.*)\]$/, "$1");
	const isNumeric = /^(?:0x[0-9a-f]*|\d+)(?:\.(?:0x[0-9a-f]*|\d+))*$/.test(address);
	if (address.includes(":") || isNumeric) {
		// Only the plain dotted form of IPv4 is accepted: 127.1, 2130706433 and 0x7f000001 also reach loopback.
		const isDottedQuad = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/.test(address);
		if ((!address.includes(":") && !isDottedQuad) || !isPublicAddress(address)) {
			throw new Error("Private IMAP hosts are not allowed");
		}
		return;
	}
	if (isForbiddenHostname(value)) throw new Error("IMAP host is not allowed");
}

/** A public-looking name can still resolve to a private address. */
export async function assertImapHostResolvesPublic(host: string): Promise<void> {
	const value = host.trim().toLowerCase().replace(/\.$/, "");
	if (value.includes(":") || /^[\d.]+$/.test(value)) return;
	const [v4, v6] = await Promise.all([queryDns(value, "A"), queryDns(value, "AAAA")]);
	// A name with no records is left to fail at connect time.
	if ([...v4, ...v6].some((address) => !isPublicAddress(address))) {
		throw new Error("Private IMAP hosts are not allowed");
	}
}
