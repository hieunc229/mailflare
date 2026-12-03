import type { MailboxOption } from "@/components/mailbox-provider";
import { clearMailboxesCache } from "@/components/mailbox-provider-utils";
import { authFetch } from "@/lib/auth/client";
import { requestError } from "@/lib/http/client-error";
import type {
	CurrentMailboxFormResponse,
	MailboxAutoReplyResponse,
	MailboxAutoReplySettings,
	MailboxSignatureResponse,
} from "./types";
import type {
	AccountSettingsResponse,
	ChangePasswordResponse,
	MfaEnrollmentResponse,
	MfaRecoveryCodesResponse,
} from "./types";

export function getMailboxAddress(mailbox: Pick<MailboxOption, "localPart" | "hostname">): string {
	return `${mailbox.localPart}@${mailbox.hostname}`;
}

export async function updateCurrentMailboxName(id: string, displayName: string): Promise<MailboxOption> {
	const res = await authFetch(`/api/mailboxes/${id}`, {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ displayName }),
	});
	const data = (await res.json()) as CurrentMailboxFormResponse;

	if (!res.ok || !data.mailbox) {
		throw new Error(typeof data.error === "string" ? data.error : "Failed to update mailbox");
	}
	clearMailboxesCache();

	return {
		id: data.mailbox.id,
		domainId: data.mailbox.domainId,
		localPart: data.mailbox.localPart,
		hostname: data.mailbox.hostname,
		displayName: data.mailbox.displayName,
		hasAvatar: data.mailbox.hasAvatar,
		isPrimary: data.mailbox.isPrimary,
	};
}

export async function loadAccountSettings(): Promise<Required<AccountSettingsResponse>["user"]> {
	const res = await authFetch("/api/auth/me");
	const data = (await res.json()) as AccountSettingsResponse;

	if (!res.ok || !data.user) {
		throw new Error(typeof data.error === "string" ? data.error : "Failed to load account");
	}

	return data.user;
}

export async function updateMailboxSignature(mailboxId: string, signature: string): Promise<string> {
	const res = await authFetch(`/api/mailboxes/${mailboxId}`, {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ signature }),
	});
	const data = (await res.json()) as MailboxSignatureResponse;
	if (!res.ok || !data.mailbox) {
		throw new Error(typeof data.error === "string" ? data.error : "Failed to update signature");
	}
	clearMailboxesCache();
	return data.mailbox.signature ?? "";
}

export async function updateMailboxAutoReply(
	mailboxId: string,
	settings: MailboxAutoReplySettings,
): Promise<MailboxAutoReplySettings> {
	const res = await authFetch(`/api/mailboxes/${mailboxId}`, {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			autoReplyEnabled: settings.enabled,
			autoReplySubject: settings.subject,
			autoReplyBody: settings.body,
		}),
	});
	const data = (await res.json()) as MailboxAutoReplyResponse;
	if (!res.ok || !data.mailbox) {
		throw new Error(typeof data.error === "string" ? data.error : "Failed to update auto-reply");
	}
	clearMailboxesCache();
	return {
		enabled: data.mailbox.autoReplyEnabled,
		subject: data.mailbox.autoReplySubject,
		body: data.mailbox.autoReplyBody,
	};
}

export async function updatePassword(currentPassword: string, newPassword: string, stepUpToken?: string): Promise<void> {
	const res = await authFetch("/api/settings/password", {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ currentPassword, newPassword, stepUpToken }),
	});
	const data = (await res.json()) as ChangePasswordResponse;

	if (!res.ok) throw requestError(data, "Failed to change password");
}

export async function beginMfaEnrollment(password: string | null, stepUpToken?: string): Promise<Required<Pick<MfaEnrollmentResponse, "secret" | "otpauthUrl" | "qrSvg">>> {
	const res = await authFetch("/api/settings/mfa/enroll", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ password: password ?? undefined, stepUpToken }),
	});
	const data = (await res.json()) as MfaEnrollmentResponse;
	if (!res.ok || !data.secret || !data.otpauthUrl || !data.qrSvg) throw requestError(data, "Could not start enrolment");
	return { secret: data.secret, otpauthUrl: data.otpauthUrl, qrSvg: data.qrSvg };
}

export async function confirmMfaEnrollment(code: string): Promise<string[]> {
	const res = await authFetch("/api/settings/mfa/confirm", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ code }),
	});
	const fallback = "Could not confirm the code";
	// An error body is not always JSON (a platform 500 is HTML), so fall back to the generic message.
	if (!res.ok) throw requestError((await res.json().catch(() => ({}))) as { error?: unknown; code?: unknown }, fallback);
	const data = (await res.json()) as MfaRecoveryCodesResponse;
	if (!data.recoveryCodes) throw requestError({}, fallback);
	return data.recoveryCodes;
}

export async function disableMfa(input: { password?: string; stepUpToken?: string }): Promise<void> {
	const res = await authFetch("/api/settings/mfa/disable", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(input),
	});
	const data = (await res.json()) as { error?: unknown; code?: unknown };
	if (!res.ok) throw requestError(data, "Could not turn off two-factor authentication");
}
