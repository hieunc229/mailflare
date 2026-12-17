import type { LicensePlan } from "./types";

export const LICENSE_PRODUCT_IDS: Record<Exclude<LicensePlan, "community">, string> = {
	pro: "ebafa58f-af9f-4b8a-a48d-6cfd44dd2053",
	team: "7b9028ba-2da9-4875-9f74-43550ad333a6",
	// The former Team product (unlimited seats), renamed to Business; its keys keep working.
	business: "6e42b54c-3221-4f8f-93a7-bab494f9e224",
};

export const LICENSE_STATUS_CHANGED_EVENT = "mailflare:license-status-changed";

/** Paymug store that serves the embedded payment box. */
export const PAYMUG_STORE_URL = "https://store.paymug.co";
