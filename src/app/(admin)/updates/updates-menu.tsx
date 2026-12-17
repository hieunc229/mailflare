"use client";

import { Fragment } from "react";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/design-system";
import type { SystemOverview } from "@/lib/system/types";
import { cn } from "@/lib/utils";

export type MenuView = "system" | "available" | "installed" | "updates";
export const MENU_VIEWS: MenuView[] = ["installed", "updates", "available", "system"];
export const isMenuView = (value: string | null | undefined): value is MenuView => MENU_VIEWS.includes(value as MenuView);

/** The number next to each menu entry. */
export function viewCounts(data: SystemOverview | undefined): Record<MenuView, number> {
	const items = data?.items ?? [];
	const listed = data?.listed ?? [];
	const missing = items.filter((item) => !item.inBuild && !listed.some((entry) => entry.id === item.id));
	const updates = items.filter((item) => item.inBuild && (item.update?.available || item.listUpdate)).length + (data?.system.update?.available ? 1 : 0);
	return { system: 1, available: missing.length + listed.length, installed: items.filter((item) => item.inBuild).length, updates };
}

/** The menu on the right of the Updates pages: the four views (search is the top bar, `in:updates`). `view` is null on a page that is none of them (a plugin page). */
export function UpdatesMenu({ view, counts, onSelect }: { view: MenuView | null; counts: Record<MenuView, number>; onSelect: (view: MenuView) => void }) {
	const { t } = useLanguage();
	return (
		<div className="order-first w-full shrink-0 space-y-3 lg:fixed lg:right-4 lg:top-22 lg:w-48">
			<nav aria-label={t("system.title")} className="space-y-px">
				{MENU_VIEWS.map((id) => (
					<Fragment key={id}>
						{id === "system" && <hr className="my-2 border-neutral-200/70" />}
						<Button variant="ghost" size="sm" aria-current={view === id ? "page" : undefined} className={cn("h-8 w-full justify-between rounded-full px-3.5 text-[13.6px] text-neutral-700 hover:bg-stone-200/60", view === id ? "bg-blue-100 font-semibold hover:bg-blue-100" : "font-[450]")} onClick={() => onSelect(id)}>
							<span>{t(`system.menu.${id}`)}</span>
							{id !== "system" && <span className="rounded-full bg-neutral-200/70 px-2 text-xs font-medium">{counts[id]}</span>}
						</Button>
					</Fragment>
				))}
			</nav>
		</div>
	);
}
