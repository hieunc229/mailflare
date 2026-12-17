import type { TranslationKey } from "@/lib/i18n/types";
import type { LucideIcon } from "@/components/icons";
import type { LicenseStatus } from "@/lib/licenses/types";

export type LicensePlan = {
	name: string;
	price: number;
	descriptionKey: TranslationKey;
	featureKeys: TranslationKey[];
	icon: LucideIcon;
	/** Address segment of the checkout page: /licenses/<id>. */
	id: Exclude<import("@/lib/licenses/types").LicensePlan, "community">;
	/** Paymug product shown in the embedded payment box. */
	productId: string;
	originalPrice?: number,
};

export type LicenseAction = "activate" | "validate" | "deactivate";

export type ActivatableLicensePlan = "pro" | "team" | "business";

export type LicenseResponse = {
	license?: LicenseStatus;
	error?: string;
};
