"use client";

import { Fragment, type ReactNode } from "react";
import { ChevronRight } from "@/components/icons";
import { Button, Panel, SectionHeading } from "@/design-system";
import { cn } from "@/lib/utils";

export type SettingsCrumb = { label: string; onClick?: () => void };

/** Look of a list inside a settings page, shared by the credential lists and the mailbox list. */
export const settingsTableClass = "[&_th]:py-3 [&_th]:uppercase [&_td]:py-4 [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-accent-tint/40";

/**
 * Frame of a settings page: a header that stays on top (title, or breadcrumb when the page opens a deeper view, plus
 * actions), then the content inside a padded container. `aside` is a menu shown to the right.
 *
 * @example
 * <SettingsPage crumbs={[{ label: "Credentials", onClick: back }, { label: "New API key" }]}>…</SettingsPage>
 */
export function SettingsPage({ crumbs, actions, headerActions, aside, children, className, sections = false, bare = false }: { crumbs: SettingsCrumb[]; actions?: ReactNode; /** Shown at the right of the header, for a link to a related page. */ headerActions?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; /** The children are separate `SettingsSection` containers instead of one. */ sections?: boolean; /** No white box around the content, for a page that shows a table. */ bare?: boolean }) {
	const last = crumbs.length - 1;
	return (
		<div className="flex flex-1 flex-col pb-4">
			<header className="z-10 flex items-center gap-4 bg-linear-to-b from-canvas from-75% to-transparent py-4 md:sticky md:top-0">
				<nav aria-label="Breadcrumb" className="mr-auto flex min-w-0 items-center gap-2">
					{crumbs.map((crumb, index) => (
						<Fragment key={`${index}:${crumb.label}`}>
							{index > 0 && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-muted" />}
							{index === last
								? <h1 className={cn("truncate text-fg", last === 0 ? "text-xl font-semibold" : "text-sm font-medium")}>{crumb.label}</h1>
								: <Button variant="ghost" size="icon" className="h-auto shrink-0 rounded-none text-sm font-medium text-fg-muted hover:bg-transparent hover:text-fg disabled:opacity-100" disabled={!crumb.onClick} onClick={crumb.onClick}>{crumb.label}</Button>}
						</Fragment>
					))}
				</nav>
				{/* The modal's close button sits in the top right corner. */}
				{headerActions && <div className="shrink-0 pr-10">{headerActions}</div>}
			</header>
			<div className={cn("flex flex-col gap-4", aside && "md:flex-row md:items-start")}>
				{sections || bare
					? <div className={cn("min-w-0 flex-1 space-y-4", className)}>{children}</div>
					: <Panel padding="lg" data-section-body="" className={cn("min-w-0 flex-1 space-y-6", className)}>{children}</Panel>}
				{aside}
			</div>
			{actions && <div className="pointer-events-none sticky bottom-4 z-20 mt-auto flex justify-end pt-4 md:bottom-0 md:pb-4 [&>*]:pointer-events-auto [&>*]:shadow-lg">{actions}</div>}
		</div>
	);
}

/**
 * One container of a page made of several (`SettingsPage` with `sections`): a white block, with its title and
 * description above it. The first section on a page shows no title, since the page header already names it.
 *
 * @example
 * <SettingsSection title="Compose" description="Defaults for new messages."><ComposeDefaultsSettings /></SettingsSection>
 */
export function SettingsSection({ title, description, info, id, children, bare = false, keepTitle = false }: { title?: string; description?: string; info?: string; id?: string; children: ReactNode; /** No white box, for a section that shows a table. */ bare?: boolean; /** Show the title even when this is the first section. */ keepTitle?: boolean }) {
	return (
		<section id={id} data-setting-section="" className="group/section mb-6 space-y-3">
			{title && <SectionHeading level={3} title={title} description={description} info={info} className={cn("px-1", !keepTitle && "group-first/section:hidden")} />}
			{bare ? <div data-section-body="">{children}</div> : <Panel padding="lg" data-section-body="">{children}</Panel>}
		</section>
	);
}
