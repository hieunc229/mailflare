import type { AwsCapabilityReport } from "@/lib/aws/aws-types";
import type { SesSendingView } from "@/lib/aws/ses-sending-types";
import type { ResendDomainView } from "@/lib/domains/resend-domain-types";
import type { DomainSetupSnapshot } from "@/lib/domains/setup-snapshot-types";
import type { ProviderStateKind } from "@/lib/domains/provider-state-types";
import type { ReceivingChecklistView } from "./types";

// Each returns null when nothing saved can be shown, which leaves the skeleton up.

export function resendSendingSeed(saved: DomainSetupSnapshot | undefined) {
	if (!saved) return null;
	if (!saved.resendKey.configured) return { keyConfigured: false, view: null };
	const view = saved.states["resend-sending-view"] as ResendDomainView | undefined;
	return view ? { keyConfigured: true, view } : null;
}

export function sesSendingSeed(saved: DomainSetupSnapshot | undefined) {
	if (!saved?.aws) return null;
	if (!saved.aws.status.configured) return { credentials: false, view: null };
	const view = saved.states["ses-sending-view"] as SesSendingView | undefined;
	return view ? { credentials: true, view } : null;
}

export function receivingSeed(saved: DomainSetupSnapshot | undefined, provider: "resend" | "ses") {
	if (!saved) return null;
	if (provider === "ses" && saved.aws && !saved.aws.status.configured) return { credentials: false, view: null };
	const view = saved.states[`${provider}-receiving-view`] as ReceivingChecklistView | undefined;
	if (!view) return null;
	const keyStep = view.steps.find((step) => step.key === "key");
	return { credentials: provider === "resend" && keyStep ? keyStep.ok : true, view };
}

export function awsSeed(saved: DomainSetupSnapshot | undefined) {
	if (!saved?.aws) return null;
	const report = (saved.states["aws-report"] as AwsCapabilityReport | undefined) ?? null;
	return saved.aws.status.configured && !report ? null : { status: saved.aws.status, policy: saved.aws.policy, report };
}

// The snapshot is one shared object that outlives the sections, so they write into it in place.
export function rememberState(saved: DomainSetupSnapshot, kind: ProviderStateKind, value: unknown) {
	saved.states[kind] = value;
}

export function rememberResendKey(saved: DomainSetupSnapshot, configured: boolean) {
	saved.resendKey.configured = configured;
}
