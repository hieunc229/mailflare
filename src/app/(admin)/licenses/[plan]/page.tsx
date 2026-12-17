import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "@/components/icons";
import { CardTitle } from "@/components/ui/card";
import { getServerTranslator } from "@/lib/i18n/server";
import { PaymugEmbed } from "../paymug-embed";
import { findLicensePlan } from "../utils";

export default async function LicenseCheckoutPage({ params }: { params: Promise<{ plan: string }> }) {
	const { plan: planId } = await params;
	const plan = findLicensePlan(planId);
	if (!plan) notFound();
	const t = await getServerTranslator();

	return (
		<div className="space-y-6">
			<nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm py-2 sticky top-0">
				<Link href="/licenses" className="shrink-0 font-medium text-neutral-500 hover:text-neutral-900">{t("licenses.title")}</Link>
				<ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-neutral-400" />
				<span className="truncate font-medium text-neutral-900">{plan.name}</span>
			</nav>
			<CardTitle>{plan.name}</CardTitle>
			<PaymugEmbed productId={plan.productId} />
		</div>
	);
}
