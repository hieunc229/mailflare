import { useQuery } from "@tanstack/react-query";
import type { ReceivingStep } from "@/lib/aws/ses-receiving-types";
import { requestJson } from "./api";
import type { Domain, ProviderCheck, ReceivingStatusResponse, SendingStatusResponse } from "./types";

const STEP_LABELS: Record<string, string> = {
	key: "API key", mx: "MX", verified: "Verified", webhook: "Webhook",
	region: "Region", bucket: "S3", topic: "SNS", rule: "Rule",
};

// These ask the provider's API, so a result is reused until something invalidates it.
const options = { staleTime: 5 * 60_000, refetchOnWindowFocus: false, retry: 1 } as const;

/**
 * What Resend or SES still needs for a domain, for its row in the list. Cloudflare is covered by the DNS
 * records there. A check that has not loaded or cannot be read is left out rather than shown as failing.
 */
export function useProviderChecks(domain: Domain) {
	const receivingProvider = domain.receivingProvider === "resend" || domain.receivingProvider === "ses" ? domain.receivingProvider : null;
	const sendingProvider = domain.sendingProvider === "resend" || domain.sendingProvider === "ses" ? domain.sendingProvider : null;

	const receiving = useQuery({
		queryKey: ["receiving-status", domain.id, receivingProvider],
		queryFn: () => requestJson<ReceivingStatusResponse>(`/api/domains/${domain.id}/receiving/${receivingProvider}`, "GET"),
		enabled: !!receivingProvider,
		...options,
	});
	const sending = useQuery({
		queryKey: ["sending-status", domain.id, sendingProvider],
		queryFn: () => requestJson<SendingStatusResponse>(`/api/domains/${domain.id}/sending`, "GET"),
		enabled: !!sendingProvider,
		...options,
	});

	const data = receivingProvider ? receiving.data : undefined;
	const steps: ReceivingStep[] = data?.credentials === false
		? [{ key: "key", label: "API key", ok: false }]
		: data?.view?.steps ?? [];
	const receivingReady = data?.credentials === false ? false : data?.view ? data.view.ready : null;

	const verified = sendingProvider === "resend"
		? sending.data?.resendStatus ? sending.data.resendStatus === "verified" : null
		: sendingProvider === "ses" ? sending.data?.sesVerified ?? null : null;

	const checks: ProviderCheck[] = [
		// The API key row only matters while it is missing. Whether receiving and sending work at all is on the badges.
		...steps.filter((step) => step.key !== "domain" && (step.key !== "key" || !step.ok)).map((step) => ({ id: step.key, label: STEP_LABELS[step.key] ?? step.label, title: step.label, ok: step.ok })),
	];

	return { checks, receivingReady, sendingReady: verified };
}
