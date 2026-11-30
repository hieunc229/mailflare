export const isInboundSmtpMx = (content: string) => /inbound-smtp\.[a-z0-9-]+\.amazonaws\.com\.?$/i.test(content.trim());

/** Resend inbound MX: the SES-style host, or the newer `receive[-<region>].forge.rmta.net` host. */
export const isResendInboundMx = (content: string) =>
	isInboundSmtpMx(content) || /^receive(-[a-z0-9-]+)?\.forge\.rmta\.net\.?$/i.test(content.trim());
