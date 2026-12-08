import { PageHeading } from "@/components/page-heading";
import { InboxRules } from "@/components/settings/inbox-rules";
import { DomainRouting } from "@/components/settings/domain-routing/domain-routing";

export default function SettingsRulesPage() {
	return (
		<div className="space-y-12">
			<PageHeading labelKey="settings.nav.rules" />
			{/* <div>
				<h1 className="text-2xl md:text-3xl font-medium text-neutral-900">Rules</h1>
				<p className="mt-1 text-sm text-neutral-500">
					Rules for the selected inbox.
				</p>
			</div> */}
			<div data-setting-section="" className="pb-6 empty:hidden">
				<DomainRouting />
			</div>
			<div data-setting-section="" className="py-6 [div:empty+&]:pt-0">
				<InboxRules />
			</div>
		</div>
	);
}
