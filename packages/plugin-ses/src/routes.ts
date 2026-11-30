import { AwsError } from "@mailflare/plugin-sdk/aws";
import { readRawBody, RequestBodyTooLargeError, type ConnectorRouteInput, type MailConnector, type MailHost } from "@mailflare/plugin-sdk/mail";
import { z } from "zod";
import { clearAwsConfig, getAwsConfig, getAwsConfigStatus, saveAwsConfig } from "./config";
import { MAX_EVENT_BYTES, processSesFeedback } from "./events";
import { removeSesFeed, setupSesFeed } from "./feed";
import { handleSesInbound } from "./inbound";
import { getSesSendingView, setupSesSending } from "./sending";
import { AWS_IAM_POLICY, AwsCredentialsError, validateAwsConfig } from "./validate";

const noStore = { "Cache-Control": "no-store" };

const credentials = z.object({
	accessKeyId: z.string().trim().regex(/^[A-Z0-9]{16,128}$/, "That does not look like an AWS access key ID"),
	secretAccessKey: z.string().trim().min(20).max(200),
	region: z.string().trim().toLowerCase(),
});

/** `domain` is the one named by `?domain=`, whose saved setup keeps the last permission report. */
async function readCredentials(host: MailHost, { domain }: ConnectorRouteInput) {
	const report = domain ? (await host.states.saved(domain))["aws-report"] ?? null : null;
	return Response.json({ status: await getAwsConfigStatus(host), policy: AWS_IAM_POLICY, report }, { headers: noStore });
}

/** Validates the credentials against AWS before saving them. */
async function saveCredentials(host: MailHost, { request, domain }: ConnectorRouteInput) {
	const changes = credentials.partial().safeParse(await request!.json().catch(() => null));
	if (!changes.success) return Response.json({ error: changes.error.issues[0]?.message ?? "Enter an access key ID, secret and region" }, { status: 400 });
	if ((await getAwsConfigStatus(host)).source === "environment") {
		return Response.json({ error: "AWS credentials are set by the AWS_* environment variables" }, { status: 409 });
	}
	// One field can be changed on its own: the saved credentials supply the rest.
	const parsed = credentials.safeParse({ ...(await getAwsConfig(host)), ...changes.data });
	if (!parsed.success) return Response.json({ error: "Enter an access key ID, secret and region" }, { status: 400 });
	try {
		const report = await validateAwsConfig(parsed.data);
		if (!report.sending && !report.receiving) {
			return Response.json({ error: "These credentials work but have no SES permissions. Attach the policy shown below.", report, policy: AWS_IAM_POLICY }, { status: 400 });
		}
		await saveAwsConfig(host, parsed.data, report.accountId);
		await host.states.clear();
		if (domain) await host.states.save(domain, "aws-report", report);
		return Response.json({ status: await getAwsConfigStatus(host), report }, { headers: noStore });
	} catch (error) {
		if (error instanceof AwsCredentialsError) return Response.json({ error: error.message }, { status: 400 });
		return Response.json({ error: error instanceof Error ? error.message : "Could not reach AWS" }, { status: 502 });
	}
}

/** Re-runs the capability checks against the saved credentials. */
async function checkCredentials(host: MailHost, { domain }: ConnectorRouteInput) {
	const config = await getAwsConfig(host);
	if (!config) return Response.json({ error: "No AWS credentials are configured" }, { status: 400 });
	try {
		const report = await validateAwsConfig(config);
		if (domain) await host.states.save(domain, "aws-report", report);
		return Response.json({ report }, { headers: noStore });
	} catch (error) {
		return Response.json({ error: error instanceof Error ? error.message : "Could not reach AWS" }, { status: error instanceof AwsCredentialsError ? 400 : 502 });
	}
}

async function deleteCredentials(host: MailHost) {
	await clearAwsConfig(host);
	await host.states.clear();
	return Response.json({ status: await getAwsConfigStatus(host) }, { headers: noStore });
}

/** SES sending status for a domain: identity, DKIM, DNS and sandbox state. */
async function viewDomain(host: MailHost, { domain }: ConnectorRouteInput) {
	if (!(await getAwsConfig(host))) return Response.json({ credentials: false, ses: null }, { headers: noStore });
	try {
		return Response.json({ credentials: true, ses: await host.states.read(domain!, "ses-sending-view", () => getSesSendingView(host, domain!)) }, { headers: noStore });
	} catch (error) {
		if (error instanceof AwsError && error.accessDenied) return Response.json({ credentials: true, ses: null, error: "These AWS credentials cannot manage SES identities. Re-check them under AWS credentials." }, { headers: noStore });
		return Response.json({ error: error instanceof Error ? error.message : "Could not reach AWS" }, { status: 502 });
	}
}

async function changeDomain(host: MailHost, { request, domain, userEmail }: ConnectorRouteInput) {
	const body = (await request!.json().catch(() => ({}))) as { action?: string };
	try {
		if (body.action === "test") {
			const sent = await host.sendSystemEmail({ to: userEmail!, subject: "Mailflare test email", text: `This message confirms ${domain!.hostname} can send mail through Amazon SES.`, hostname: domain!.hostname });
			if (!sent) return Response.json({ error: `Create a mailbox on ${domain!.hostname} to send the test from.` }, { status: 400 });
			return Response.json({ ok: true, to: userEmail });
		}
		if (body.action !== "setup" && body.action !== "verify") return Response.json({ error: "Unknown action" }, { status: 400 });
		const ses = body.action === "setup" ? await setupSesSending(host, domain!) : await getSesSendingView(host, domain!);
		await host.states.clear(domain!.id);
		await host.states.save(domain!, "ses-sending-view", ses);
		return Response.json({ ses }, { headers: noStore });
	} catch (error) {
		await host.states.clear(domain!.id);
		return Response.json({ error: error instanceof Error ? error.message : "AWS request failed" }, { status: 502 });
	}
}

/** Bounce and complaint notifications over SNS; public, the token, topic and SNS signature are checked. */
async function events(host: MailHost, { request }: ConnectorRouteInput) {
	let body: string;
	try {
		// Capped while reading: a chunked body declares no length.
		body = new TextDecoder().decode(await readRawBody(request!, MAX_EVENT_BYTES));
	} catch (error) {
		if (error instanceof RequestBodyTooLargeError) return Response.json({ error: "Body too large" }, { status: 413 });
		throw error;
	}
	const result = await processSesFeedback(host, { token: new URL(request!.url).searchParams.get("token") ?? "", body });
	return Response.json(result.body, { status: result.status });
}

export const sesRoutes: MailConnector["routes"] = {
	"aws.get": readCredentials,
	"aws.put": saveCredentials,
	"aws.post": checkCredentials,
	"aws.delete": deleteCredentials,
	"domain.get": viewDomain,
	"domain.post": changeDomain,
	inbound: (host, { request }) => handleSesInbound(host, request!),
	events,
	"feed.setup": async (host, { origin }) => {
		await setupSesFeed(host, origin!);
		return Response.json({ enabled: true });
	},
	"feed.delete": async (host) => {
		await removeSesFeed(host);
		return Response.json({ enabled: false });
	},
};
