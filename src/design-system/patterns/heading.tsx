import { cn } from "@/lib/utils";
import { Panel } from "./panel";
import type { PageHeaderProps, PanelSectionProps, SectionGroupProps, SectionHeadingProps } from "./types";

/**
 * Page title (`h1`) with an optional description.
 *
 * @example
 * <PageHeader title={t("activity.title")} description={t("activity.description")} />
 */
export function PageHeader({ title, description, className }: PageHeaderProps) {
	return (
		<div className={className}>
			<h1 className="text-2xl md:text-3xl font-medium text-fg">{title}</h1>
			{description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
		</div>
	);
}

/**
 * Section heading with an optional description. `level={2}` is a page section, `level={3}` a group inside a panel.
 *
 * @example
 * <SectionHeading title="Experience" description="How the inbox looks." />
 */
export function SectionHeading({ title, description, level = 2, className }: SectionHeadingProps) {
	const Heading = level === 2 ? "h2" : "h3";
	return (
		<div className={className}>
			<Heading className={cn(level === 2 ? "text-xl" : "text-base", "font-semibold text-fg")}>{title}</Heading>
			{description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
		</div>
	);
}

/**
 * One titled group inside a divided Panel.
 *
 * @example
 * <PanelSection title="Appearance" description="Theme."><AppearanceSettings /></PanelSection>
 */
export function PanelSection({ title, description, children, className, id }: PanelSectionProps) {
	return (
		<div id={id} className={cn("py-6 first:pt-0 last:pb-0", className)}>
			<SectionHeading level={3} title={title} description={description} className="mb-4" />
			{children}
		</div>
	);
}

/**
 * A group of related settings: a level-2 heading over one divided Panel. Put one `PanelSection` per setting inside.
 * This is the layout of Settings > Inbox and of the admin General page.
 *
 * @example
 * <SectionGroup title="Sending" description="How mail leaves.">
 * 	<PanelSection title="Attachments">…</PanelSection>
 * 	<PanelSection title="Shared Files">…</PanelSection>
 * </SectionGroup>
 */
export function SectionGroup({ title, description, children, className, id }: SectionGroupProps) {
	return (
		<section id={id} className={cn("space-y-4", className)}>
			<SectionHeading title={title} description={description} />
			<Panel className="divide-y divide-line-subtle">{children}</Panel>
		</section>
	);
}
