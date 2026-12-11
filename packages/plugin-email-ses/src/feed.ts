import type { AwsConfig } from "@mailflare/plugin-sdk/aws";
import { isPublicHttps, type MailHost } from "@mailflare/plugin-sdk/mail";
import { requireAwsConfig } from "./config";
import { setIdentityNotificationTopic } from "./ses";
import { createTopic, listSubscriptions, setTopicPolicy, subscribeHttps } from "./sns";
import { getCallerIdentity } from "./sts";

const TOPIC_NAME = "mailflare-feedback";
const NOTIFICATION_TYPES = ["Bounce", "Complaint"] as const;

export type SesFeedState = { region: string; topicArn: string; token: string; endpoint: string; identities: string[] };

export async function getSesFeedState(host: MailHost): Promise<SesFeedState | null> {
	try {
		const { sesFeedback } = await host.settings.get("sesFeedback");
		return sesFeedback ? JSON.parse(sesFeedback) as SesFeedState : null;
	} catch {
		return null;
	}
}

async function saveState(host: MailHost, state: SesFeedState | null): Promise<void> {
	await host.settings.set({ sesFeedback: state ? JSON.stringify(state) : null });
}

async function attach(config: AwsConfig, identity: string, topicArn: string | null): Promise<void> {
	for (const type of NOTIFICATION_TYPES) await setIdentityNotificationTopic(config, identity, type, topicArn);
}

/**
 * Points SES bounce and complaint notifications for every SES sending domain at one SNS topic that
 * calls /api/provider-events/ses. Idempotent, so running it again repairs a partial setup.
 */
export async function setupSesFeed(host: MailHost, origin: string): Promise<SesFeedState> {
	const config = await requireAwsConfig(host);
	if (!isPublicHttps(origin)) {
		throw new Error("SNS delivers events by calling this app over public HTTPS. Set APP_URL to your public address (localhost will not work).");
	}
	const { accountId } = await getCallerIdentity(config);
	const previous = await getSesFeedState(host);
	const token = previous?.token ?? crypto.randomUUID().replace(/-/g, "");
	const endpoint = `${origin.replace(/\/$/, "")}/api/provider-events/ses?token=${token}`;
	const topicArn = await createTopic(config, TOPIC_NAME);
	await setTopicPolicy(config, topicArn, {
		Version: "2008-10-17",
		Statement: [
			{
				Sid: "AllowOwner",
				Effect: "Allow",
				Principal: { AWS: "*" },
				Action: ["SNS:GetTopicAttributes", "SNS:SetTopicAttributes", "SNS:AddPermission", "SNS:RemovePermission", "SNS:DeleteTopic", "SNS:Subscribe", "SNS:ListSubscriptionsByTopic", "SNS:Publish"],
				Resource: topicArn,
				Condition: { StringEquals: { "AWS:SourceOwner": accountId } },
			},
			{
				Sid: "AllowSESPublish",
				Effect: "Allow",
				Principal: { Service: "ses.amazonaws.com" },
				Action: "SNS:Publish",
				Resource: topicArn,
				Condition: { StringEquals: { "AWS:SourceAccount": accountId } },
			},
		],
	});
	if (!(await listSubscriptions(config, topicArn)).some((subscription) => subscription.endpoint === endpoint)) {
		await subscribeHttps(config, topicArn, endpoint);
	}
	const identities: string[] = [];
	for (const hostname of await host.domainsSendingThrough()) {
		await attach(config, hostname, topicArn);
		identities.push(hostname);
	}
	const state: SesFeedState = { region: config.region, topicArn, token, endpoint, identities };
	await saveState(host, state);
	return state;
}

/** Detaches the identities and forgets the feed. The topic stays: SNS topics cost nothing. */
export async function removeSesFeed(host: MailHost): Promise<void> {
	const state = await getSesFeedState(host);
	if (!state) return;
	const config = await requireAwsConfig(host);
	for (const identity of state.identities) await attach(config, identity, null);
	await saveState(host, null);
}

/** Called when a domain starts sending through SES: a failure here must never break sending setup. */
export async function attachSesFeedToIdentity(host: MailHost, hostname: string): Promise<void> {
	try {
		const state = await getSesFeedState(host);
		if (!state) return;
		await attach(await requireAwsConfig(host), hostname, state.topicArn);
		if (!state.identities.includes(hostname)) await saveState(host, { ...state, identities: [...state.identities, hostname] });
	} catch (error) {
		console.error(`SES bounce feed was not attached to ${hostname}`, error);
	}
}
