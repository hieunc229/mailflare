import type { AwsConfig, AwsConfigStatus } from "@mailflare/plugin-sdk/aws";
import type { MailHost } from "@mailflare/plugin-sdk/mail";

/** Regions where SES can receive mail (SES inbound is not offered everywhere). */
export const SES_RECEIVING_REGIONS = [
	"us-east-1", "us-east-2", "us-west-2", "ap-south-1", "ap-southeast-1", "ap-southeast-2", "ap-northeast-1",
	"ca-central-1", "eu-central-1", "eu-west-1", "eu-west-2", "sa-east-1", "us-gov-west-1",
];

const REGION_PATTERN = /^[a-z]{2}(-gov)?-[a-z]+-\d$/;

export function isValidRegion(region: string): boolean {
	return REGION_PATTERN.test(region);
}

type StoredAws = { accessKeyId?: string; secretAccessKey?: string; region?: string; accountId?: string };

async function readStored(host: MailHost): Promise<StoredAws | null> {
	const { awsConfig } = await host.settings.get("awsConfig");
	if (!awsConfig) return null;
	try { return JSON.parse(awsConfig) as StoredAws; } catch { return null; }
}

function readEnvConfig(host: MailHost): AwsConfig | null {
	const vars = host.env;
	const accessKeyId = vars.AWS_ACCESS_KEY_ID?.trim();
	const secretAccessKey = vars.AWS_SECRET_ACCESS_KEY?.trim();
	const region = (vars.AWS_REGION ?? vars.AWS_DEFAULT_REGION)?.trim();
	return accessKeyId && secretAccessKey && region ? { accessKeyId, secretAccessKey, region } : null;
}

/** The AWS_* environment variables, falling back to the saved credentials. */
export async function getAwsConfig(host: MailHost): Promise<AwsConfig | null> {
	const fromEnv = readEnvConfig(host);
	if (fromEnv) return fromEnv;
	const stored = await readStored(host);
	return stored?.accessKeyId && stored.secretAccessKey && stored.region
		? { accessKeyId: stored.accessKeyId, secretAccessKey: stored.secretAccessKey, region: stored.region }
		: null;
}

export async function requireAwsConfig(host: MailHost): Promise<AwsConfig> {
	const config = await getAwsConfig(host);
	if (!config) throw new Error("AWS is selected but no credentials are configured");
	return config;
}

export async function getAwsConfigStatus(host: MailHost): Promise<AwsConfigStatus> {
	const fromEnv = !!readEnvConfig(host);
	const stored = fromEnv ? null : await readStored(host);
	const config = await getAwsConfig(host);
	if (!config) return { configured: false, source: null, region: null, accessKeyHint: null, accountId: null };
	return {
		configured: true,
		source: fromEnv ? "environment" : "settings",
		region: config.region,
		accessKeyHint: config.accessKeyId.slice(-4),
		accountId: stored?.accountId ?? null,
	};
}

export async function saveAwsConfig(host: MailHost, config: AwsConfig, accountId: string): Promise<void> {
	await host.settings.set({ awsConfig: JSON.stringify({ ...config, accountId }) });
}

export async function clearAwsConfig(host: MailHost): Promise<void> {
	await host.settings.set({ awsConfig: null });
}
