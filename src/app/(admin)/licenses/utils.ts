import { defaultTranslator, type Translator } from "@/lib/i18n/utils";
import { Building2, Sparkles, Users } from "@/components/icons";
import { LICENSE_PRODUCT_IDS } from "@/lib/licenses/constants";
import type { LicensePlan } from "./types";
import { authFetch } from "@/lib/auth/client";
import { formatUserDate } from "@/lib/time/utils";
import { LICENSE_STATUS_CHANGED_EVENT } from "@/lib/licenses/constants";
import type { ActivatableLicensePlan, LicenseAction, LicenseResponse } from "./types";

export const LICENSE_PLANS: LicensePlan[] = [
	{
		id: "pro",
		name: "Pro",
		price: 29,
		originalPrice: 39,
		descriptionKey: "licenses.pro.description",
		featureKeys: ["licenses.pro.feature1", "licenses.pro.feature2", "licenses.keepVersion"],
		icon: Sparkles,
		productId: LICENSE_PRODUCT_IDS.pro,
	},
	{
		id: "team",
		name: "Team",
		price: 249,
		descriptionKey: "licenses.team.description",
		featureKeys: ["licenses.team.feature1", "licenses.team.feature2", "licenses.team.feature3", "licenses.keepVersion"],
		icon: Users,
		productId: LICENSE_PRODUCT_IDS.team,
	},
	{
		id: "business",
		name: "Business",
		price: 599,
		descriptionKey: "licenses.business.description",
		featureKeys: ["licenses.business.feature1", "licenses.business.feature2", "licenses.business.feature3", "licenses.keepVersion"],
		icon: Building2,
		productId: LICENSE_PRODUCT_IDS.business,
	},
];

export function findLicensePlan(id: string): LicensePlan | undefined {
	return LICENSE_PLANS.find((plan) => plan.id === id);
}

export async function loadLicenseStatus(): Promise<NonNullable<LicenseResponse["license"]>> {
	const response = await authFetch("/api/licenses");
	const data = (await response.json()) as LicenseResponse;
	if (!response.ok || !data.license) throw new Error(data.error ?? defaultTranslator("licenses.loadFailed"));
	return data.license;
}

export async function runLicenseAction(
	action: LicenseAction,
	licenseKey: string,
	plan?: ActivatableLicensePlan,
): Promise<NonNullable<LicenseResponse["license"]>> {
	const response = await authFetch(`/api/licenses/${action}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ licenseKey, ...(plan ? { plan } : {}) }),
	});
	const data = (await response.json()) as LicenseResponse;
	if (!response.ok || !data.license) throw new Error(data.error ?? defaultTranslator("licenses.requestFailed"));
	window.dispatchEvent(new Event(LICENSE_STATUS_CHANGED_EVENT));
	return data.license;
}

export function formatLicensePlan(plan: string, t: Translator = defaultTranslator): string {
	return plan === "business" ? "Business" : plan === "team" ? "Team" : plan === "pro" ? "Pro" : t("licenses.communityPlan");
}

export function formatLicenseDate(value: Date | string | null): string | null {
	if (!value) return null;
	return formatUserDate(value, { dateStyle: "medium", timeStyle: "short" });
}
