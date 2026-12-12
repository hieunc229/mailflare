/** Where an account with no usable app lands: a small system page (account, sign out, "ask your admin"). */
export const SYSTEM_LANDING_PATH = "/welcome";

type LandingApp = { id: string; href: string; order: number };

/** The page a signed-in account opens first: the `entry` app when it is on for it, else the inbox, else its first app in menu order, else the system page. */
export function landingPath(apps: readonly LandingApp[], entry = "app-email"): string {
	const chosen = apps.find((app) => app.id === entry);
	if (chosen) return chosen.href;
	if (apps.some((app) => app.id === "app-email")) return "/inbox";
	const first = [...apps].sort((a, b) => a.order - b.order)[0];
	return first ? first.href : SYSTEM_LANDING_PATH;
}
