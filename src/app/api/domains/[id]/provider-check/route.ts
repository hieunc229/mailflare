import { NextResponse } from "next/server";
import { getEnv } from "@/lib/cloudflare";
import { requireUser } from "@/lib/auth/cookies";
import { getDomainForUser } from "@/lib/domains/service";
import { readProviderState } from "@/lib/domains/provider-state";
import { findMailConnector, mailConnector } from "@/lib/mail-connectors/registry";
import { isMailProvider } from "@/lib/mail-connectors/providers";
import type { ConnectorCheck } from "@mailflare/plugin-sdk/mail";

type Params = { params: Promise<{ id: string }> };

const originOf = (env: CloudflareEnv, request: Request) => env.APP_URL?.trim() || new URL(request.url).origin;

/**
 * Whether a connector plugin's sending or receiving works for this domain: `?provider=<id>&direction=sending|receiving`.
 * Answers `{ ok, error?, detail? }`, saved until `&recheck=true`. SMTP and IMAP keep their own check routes.
 */
export async function GET(request: Request, { params }: Params) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	const domain = await getDomainForUser(env, user.id, id);
	if (!domain) return NextResponse.json({ error: "Not found" }, { status: 404 });
	const url = new URL(request.url);
	const provider = url.searchParams.get("provider") ?? "";
	const direction = url.searchParams.get("direction") === "receiving" ? "receiving" : "sending";
	const recheck = url.searchParams.get("recheck") === "true";
	if (provider === "none" || !isMailProvider(provider, direction) || !findMailConnector(provider)) return NextResponse.json({ error: "Unknown provider" }, { status: 400 });
	const origin = originOf(env, request);
	const check = await readProviderState<ConnectorCheck>(env, domain, `${provider}-${direction}-check`, async () => {
		try {
			const { connector, host } = mailConnector(env, provider);
			if (direction === "sending") {
				if (connector.sending.check) return await connector.sending.check(host, domain, { recheck });
				await connector.configure(host);
				return { ok: true };
			}
			if (connector.receiving.check) return await connector.receiving.check(host, domain, { recheck, origin });
			const present = await connector.receiving.presence(host, domain);
			return present === false ? { ok: false, error: "Receiving is not set up for this domain yet." } : { ok: true };
		} catch (error) {
			return { ok: false, error: error instanceof Error ? error.message : "Could not reach the provider" };
		}
	}, { recheck });
	return NextResponse.json(check, { headers: { "Cache-Control": "no-store" } });
}
