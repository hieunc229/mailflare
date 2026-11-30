import { AWS_IAM_POLICY } from "@/lib/aws/validate";
import { getAwsConfigStatus } from "@/lib/aws/config";
import { readSavedProviderStates } from "@/lib/domains/provider-state";
import type { DomainSetupSnapshot } from "@/lib/domains/setup-snapshot-types";
import type { DomainRow } from "@/lib/domains/types";
import { connectorQuery } from "@/lib/mail-connectors/registry";

/** Read from the database and environment only. The key source and AWS details are for the primary administrator. */
export async function getDomainSetupSnapshot(env: CloudflareEnv, domain: DomainRow, primaryAdmin: boolean): Promise<DomainSetupSnapshot> {
	const [states, key, aws] = await Promise.all([
		readSavedProviderStates(env, domain),
		connectorQuery<DomainSetupSnapshot["resendKey"]>(env, "resend", "keyStatus", { configured: false, source: null }),
		primaryAdmin ? getAwsConfigStatus(env) : null,
	]);
	if (!primaryAdmin) delete states["aws-report"];
	return {
		states,
		resendKey: { configured: key.configured, source: primaryAdmin ? key.source : null },
		aws: aws ? { status: aws, policy: AWS_IAM_POLICY } : null,
	};
}
