import type { AwsConfigStatus } from "@/lib/aws/aws-types";
import type { SavedProviderStates } from "@/lib/domains/provider-state-types";

/** What the provider setup sections can show before their own requests answer. */
export type DomainSetupSnapshot = {
	states: SavedProviderStates;
	resendKey: { configured: boolean; source: "environment" | "settings" | null };
	/** Null unless the viewer may manage the AWS credentials. */
	aws: { status: AwsConfigStatus; policy: unknown } | null;
};
