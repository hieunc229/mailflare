"use client";

import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Alert, Button } from "@/design-system";
import { requestJson } from "./api";

type Check = { ok: boolean; error?: string; detail?: string };

type Props = {
	/** Answers `{ ok, error?, detail? }`; `?recheck=true` makes it ask the server again. */
	url: string;
	hint: string;
	/** Reports whether the connection works (null while unknown). */
	onStatus?: (ok: boolean | null) => void;
};

/** Connection check for a provider configured only through environment variables (SMTP, IMAP). */
export default function EnvProviderStatus({ url, hint, onStatus }: Props) {
	const { t } = useLanguage();
	const [check, setCheck] = useState<Check | null>(null);
	const [loading, setLoading] = useState(true);
	const [recheck, setRecheck] = useState({ count: 0, fresh: false });
	const [checkedUrl, setCheckedUrl] = useState(url);
	if (checkedUrl !== url) {
		setCheckedUrl(url);
		setLoading(true);
	}

	useEffect(() => {
		let active = true;
		requestJson<Check>(recheck.fresh ? `${url}${url.includes("?") ? "&" : "?"}recheck=true` : url, "GET")
			.then((data) => { if (active) setCheck(data); })
			.catch((error) => { if (active) setCheck({ ok: false, error: error instanceof Error ? error.message : t("domains.providerUnreachable") }); })
			.finally(() => { if (active) setLoading(false); });
		return () => { active = false; };
	}, [url, recheck]);

	useEffect(() => { if (!loading) onStatus?.(check ? check.ok : null); }, [loading, check, onStatus]);

	const run = useCallback(() => {
		setLoading(true);
		setRecheck((value) => ({ count: value.count + 1, fresh: true }));
	}, []);

	return (
		<div className="space-y-3">
			<p className="text-sm text-fg-muted">{hint}</p>
			{check?.ok ? <Alert tone="success" role="status">{t("domains.envConnected")}{check.detail ? `: ${check.detail}` : ""}</Alert> : null}
			{check && !check.ok ? <Alert tone="danger" role="alert">{check.error}</Alert> : null}
			<Button variant="outline" size="sm" onClick={run} disabled={loading}>{loading ? t("domains.envChecking") : t("domains.envCheck")}</Button>
		</div>
	);
}
