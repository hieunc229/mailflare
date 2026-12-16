import { redirect } from "next/navigation";

/** Subscriptions live in Settings > Inbox now; the old address opens them there. */
export default function SubscriptionsRoutePage() {
	redirect("/inbox?settings=inbox/subscriptions");
}
