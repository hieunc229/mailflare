import { authFetch } from "@/lib/auth/client";
import type { SendAsAddForm, SendAsAddress, SendAsDns, SendAsMethod, SendAsOptions, SendAsSmtpForm } from "./send-as-types";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
	const response = await authFetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
	const data = (await response.json().catch(() => ({}))) as T & { error?: string };
	if (!response.ok) throw new Error(data.error ?? "Request failed");
	return data;
}

export const loadSendAs = () => call<{ options: SendAsOptions; addresses: SendAsAddress[] }>("/api/send-as");

export async function addSendAsAddress(form: SendAsAddForm): Promise<SendAsAddress> {
	const { address } = await call<{ address: SendAsAddress }>("/api/send-as", {
		method: "POST",
		body: JSON.stringify({ address: form.address, name: form.name.trim() || null, replyTo: form.replyTo.trim() || null }),
	});
	return address;
}

/** Chooses how a pending address is verified. `smtp` is only for the SMTP way. */
export async function verifySendAsAddress(id: string, method: SendAsMethod, smtp?: SendAsSmtpForm): Promise<SendAsAddress> {
	const port = smtp?.port.trim() ? Number(smtp.port) : null;
	const body = { method, ...(method === "smtp" && smtp ? { smtp: { host: smtp.host, port, security: smtp.security, username: smtp.username, password: smtp.password } } : {}) };
	return (await call<{ address: SendAsAddress }>(`/api/send-as/${id}/verify`, { method: "POST", body: JSON.stringify(body) })).address;
}

export async function confirmSendAsAddress(id: string, code: string): Promise<SendAsAddress> {
	return (await call<{ address: SendAsAddress }>(`/api/send-as/${id}/confirm`, { method: "POST", body: JSON.stringify({ code }) })).address;
}

export const resendSendAsCode = (id: string) => call<{ ok: true }>(`/api/send-as/${id}/resend`, { method: "POST", body: "{}" });
export const loadSendAsDns = (id: string) => call<{ dns: SendAsDns; address: SendAsAddress }>(`/api/send-as/${id}/dns`);
export const sendAsDnsAction = (id: string, action: "setup" | "verify") => call<{ dns: SendAsDns; address: SendAsAddress }>(`/api/send-as/${id}/dns`, { method: "POST", body: JSON.stringify({ action }) });
export const removeSendAsAddress = (id: string) => call<{ ok: true }>(`/api/send-as/${id}`, { method: "DELETE" });

export const emptySmtpForm = (): SendAsSmtpForm => ({ host: "", port: "", security: "starttls", username: "", password: "" });
