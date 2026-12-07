import { cn } from "@/lib/utils";
import { InfoHint } from "./info-hint";
import type { PageHeaderProps, PanelSectionProps, SectionGroupProps, SectionHeadingProps, SectionProps } from "./types";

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
export function SectionHeading({ title, description, info, level = 2, className }: SectionHeadingProps) {
	const Heading = level === 2 ? "h2" : "h3";
	return (
		<div className={className}>
			<div className="flex items-center gap-1">
				<Heading className={cn(level === 2 ? "text-xl" : "text-base", "font-semibold text-fg")}>{title}</Heading>
				{info && <InfoHint text={info} />}
			</div>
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
export function PanelSection({ title, description, info, children, className, id }: PanelSectionProps) {
	return (
		<div id={id} data-setting-section="" className={cn("py-6 first:pt-0 last:pb-0", className)}>
			<SectionHeading level={3} title={title} description={description} info={info} className="mb-4" />
			{children}
		</div>
	);
}

/**
 * A group of related settings: a stack of `Section` tiles, with an optional level-2 heading above. The tiles sit 4px
 * apart; only the outer corners of the stack are fully rounded. This is Settings > Account > General (Language, Time
 * zone) and the admin General page, which has no heading.
 *
 * @example
 * <SectionGroup title="General" description="Language and time zone.">
 * 	<Section title="Language">…</Section>
 * 	<Section title="Time zone">…</Section>
 * </SectionGroup>
 */
export function SectionGroup({ title, description, children, className, id }: SectionGroupProps) {
	return (
		<section id={id} className={cn("space-y-4", className)}>
			{title && <SectionHeading title={title} description={description} />}
			<div className="space-y-1 overflow-hidden rounded-3xl">{children}</div>
		</section>
	);
}

/**
 * One tile of a `SectionGroup`: a white block with its own title and optional description, a border under that header,
 * then the content.
 *
 * @example
 * <Section title="Language" description="Shown across the app."><LanguageSelector /></Section>
 */
export function Section({ title, description, children, className, id }: SectionProps) {
	return (
		<div id={id} data-setting-block="" className={cn("rounded-lg bg-surface p-6", className)}>
			<div className="border-b border-line-subtle pb-4">
				<h3 className="text-lg font-semibold text-fg">{title}</h3>
				{description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
			</div>
			<div className="mt-4">{children}</div>
		</div>
	);
}
