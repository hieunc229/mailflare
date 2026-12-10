import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import type { QuotedEmailToggleProps } from "./quoted-email-toggle-types";
import { EmailHtmlRenderer } from "@mailflare/plugin-sdk/host/components/messages/email-html-renderer";

export function QuotedEmailToggle({ html, autoAllowRemote, onAllowRemote }: QuotedEmailToggleProps) {
	const { t } = useLanguage();
	return (
		<details className="email-quote-toggle">
			<summary aria-label={t("message.quote.toggle")} title={t("message.quote.title")} />
			<EmailHtmlRenderer html={html} preserveLeadingQuote autoAllowRemote={autoAllowRemote} onAllowRemote={onAllowRemote} />
		</details>
	);
}
