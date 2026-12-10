import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/design-system";
import { getCurrentUser } from "@/lib/auth/cookies";
import { getEnv } from "@/lib/cloudflare";
import { getLandingPath } from "@/lib/apps/landing";
import { getServerTranslator } from "@/lib/i18n/server";
import { WelcomeSignOut } from "./welcome-sign-out";

export const dynamic = "force-dynamic";

/** System landing page for an account that can open no app. */
export default async function WelcomePage() {
	const env = getEnv();
	const user = await getCurrentUser(env).catch(() => null);
	if (!user || user.disabled) redirect("/login");
	// If an app became available since, go there instead of showing this page.
	const path = await getLandingPath(env, user);
	if (path !== "/welcome") redirect(path);
	const t = await getServerTranslator();
	return (
		<main className="mx-auto flex min-h-dvh max-w-md items-center px-4">
			<Card className="w-full">
				<CardHeader>
					<CardTitle>{t("welcome.title")}</CardTitle>
					<CardDescription>{t("welcome.description", { email: user.email })}</CardDescription>
				</CardHeader>
				<CardContent className="flex justify-end">
					<WelcomeSignOut label={t("welcome.signOut")} />
				</CardContent>
			</Card>
		</main>
	);
}
