"use client";

import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Alert, Button } from "@/design-system";
import { runReceivingSetup } from "./api";
import EnvProviderStatus from "./EnvProviderStatus";

type Props = {
	domainId: string;
	provider: string;
	direction: "sending" | "receiving";
	/** The connector's own one-line description. */
	hint: string;
	onStatus?: (ok: boolean | null) => void;
};

/**
 * Status and setup for a mail provider that comes from a connector plugin, one that has no screen of its own.
 * The connector answers the check; receiving can also run its setup.
 */
export default function ConnectorProviderPanel({ domainId, provider, direction, hint, onStatus }: Props) {
	const { t } = useLanguage();
	const [round, setRound] = useState(0);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [done, setDone] = useState(false);

	async function setUp() {
		setBusy(true);
		setError("");
		setDone(false);
		try {
			if (await runReceivingSetup(domainId, provider)) {
				setDone(true);
				setRound((value) => value + 1);
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : t("domains.setupFailed"));
		} finally { setBusy(false); }
	}

	return (
		<div className="space-y-3">
			<EnvProviderStatus url={`/api/domains/${domainId}/provider-check?provider=${encodeURIComponent(provider)}&direction=${direction}&round=${round}`} hint={hint} onStatus={onStatus} />
			{direction === "receiving" ? <Button size="sm" onClick={() => void setUp()} disabled={busy}>{t("domains.setUp")}</Button> : null}
			{done ? <Alert tone="success" role="status">{t("domains.setupFinished")}</Alert> : null}
			{error ? <Alert tone="danger" role="alert">{error}</Alert> : null}
		</div>
	);
}
