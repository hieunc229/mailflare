"use client";

import { ContactsPage } from "./components/contacts-page";
import { AppPageGate } from "@mailflare/plugin-sdk/host/plugins/app-page-gate";

function ContactsRoutePage() {
	return (
		<AppPageGate app="app-contacts">
			<ContactsPage />
		</AppPageGate>
	);
}

/** Screens by the name the thin page files in src/app ask for. */
export default { contacts: ContactsRoutePage };
