"use client";

import { useState, type ReactNode } from "react";
import { Archive, Trash2, X } from "@/components/icons";
import {
	Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, colorTokens,
	confirmDestructive, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
	DialogTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, durationSteps,
	EmptyState, Field, IconButton, InfoRow, Input, Label, List, ListRow, PageHeader, Panel, PanelSection,
	ProgressBar, radiusSteps, ResizeHandle, Section, SectionGroup, SectionHeading, Select, shadowSteps, Skeleton, SkeletonRows,
	spacingSteps, Spinner, Switch, Textarea, textSteps, Tooltip, weightSteps, zLayer, easeEmphasized,
	DropdownMenuCheckboxItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub,
	DropdownMenuSubContent, DropdownMenuSubTrigger, Toolbar, ToolbarButton, ToolbarDivider, ToolbarOverflow,
} from "@/design-system";
import { slugify } from "@/lib/utils";
import { gallerySections } from "./gallery-utils";

const buttonVariants = ["default", "outline", "ghost", "round", "destructive", "secondary"] as const;
const buttonSizes = ["default", "sm", "lg", "roundedSM", "icon", "round"] as const;
const badgeVariants = ["success", "default", "secondary", "outline"] as const;
const tones = ["danger", "warning", "success"] as const;

function Demo({ title, children }: { title: string; children: ReactNode }) {
	return (
		<PanelSection id={slugify(title)} title={title} className="scroll-mt-12">
			<div className="flex flex-wrap items-center gap-3">{children}</div>
		</PanelSection>
	);
}

/** Development-only style guide: every token and component with its variants and states. */
export function Gallery() {
	const [dark, setDark] = useState(false);
	const [checked, setChecked] = useState(true);
	const [width, setWidth] = useState(0);

	function toggleDark(next: boolean) {
		setDark(next);
		document.documentElement.classList.toggle("dark", next);
		document.documentElement.classList.toggle("light", !next);
	}

	return (
		<div className="flex h-dvh bg-canvas">
			<nav aria-label="Design system sections" className="w-60 shrink-0 space-y-4 overflow-y-auto border-r border-line p-4 max-md:hidden">
				{gallerySections.map((section) => (
					<div key={section.title}>
						<a href={`#${slugify(section.title)}`} className="block rounded-lg px-3 py-2 text-sm font-semibold text-fg hover:bg-surface-muted">{section.title}</a>
						{section.items.map((item) => (
							<a key={item} href={`#${slugify(item)}`} className="block rounded-lg px-3 py-1.5 text-sm text-fg-secondary hover:bg-surface-muted">{item}</a>
						))}
					</div>
				))}
			</nav>
			<main className="min-w-0 flex-1 space-y-6 overflow-y-auto p-6">
				<div className="flex items-center justify-between gap-4">
					<PageHeader title="Design system" description="Development only." />
					<label className="flex items-center gap-2 text-sm text-fg">
						Dark<Switch checked={dark} onCheckedChange={toggleDark} aria-label="Dark theme" />
					</label>
				</div>

				<div id="tokens"><SectionHeading title="Tokens" /></div>
				<Panel className="divide-y divide-line-subtle">
					{Object.entries(colorTokens).map(([group, classes]) => (
						<Demo key={group} title={group}>
							{classes.map((name) => (
								<div key={name} className="rounded-lg border border-line bg-surface p-2 text-xs text-fg-muted">
									{name.startsWith("text-") ? (
										<div className={`flex h-10 w-32 items-center justify-center rounded-md text-base font-semibold ${name} ${name === "text-on-fill" ? "bg-primary" : ""}`}>Aa</div>
									) : (
										<div className={`h-10 w-32 rounded-md ${name} ${name.startsWith("border-") ? "border-4" : ""} ${name.startsWith("outline-") ? "outline-4 outline-solid" : ""}`} />
									)}
									<p className="mt-1">{name}</p>
								</div>
							))}
						</Demo>
					))}
					<Demo title="Spacing">{spacingSteps.map((name) => <div key={name} className="text-center text-xs text-fg-muted"><div className={`mx-auto h-4 bg-primary ${name}`} />{name.slice(2)}</div>)}</Demo>
					<Demo title="Radius">{radiusSteps.map((name) => <div key={name} className={`border border-line-strong p-4 text-xs text-fg ${name}`}>{name}</div>)}</Demo>
					<Demo title="Shadow">{shadowSteps.map((name) => <div key={name} className={`rounded-lg bg-surface p-4 text-xs text-fg ${name}`}>{name}</div>)}</Demo>
					<Demo title="Type">{[...textSteps, ...weightSteps].map((name) => <span key={name} className={`text-fg ${name}`}>{name}</span>)}</Demo>
					<Demo title="Layers and motion">
						<p className="text-xs text-fg-muted">{Object.entries(zLayer).map(([key, value]) => `${key}: ${value}`).join(", ")}</p>
						{[...durationSteps, easeEmphasized].map((name) => <div key={name} className={`rounded-md bg-surface-muted p-3 text-xs text-fg transition-transform hover:translate-x-4 ${name}`}>{name}</div>)}
					</Demo>
				</Panel>

				<div id="primitives"><SectionHeading title="Primitives" /></div>
				<Panel className="divide-y divide-line-subtle">
					<Demo title="Button">
						{buttonVariants.map((variant) => <Button key={variant} variant={variant}>{variant}</Button>)}
						{buttonSizes.map((size) => <Button key={size} variant="outline" size={size}>{size}</Button>)}
						<Button disabled>disabled</Button>
					</Demo>
					<Demo title="Badge">{badgeVariants.map((variant) => <Badge key={variant} variant={variant}>{variant}</Badge>)}</Demo>
					<Demo title="Input, Textarea, Label, Select">
						<Label htmlFor="gallery-input">Label</Label>
						<Input id="gallery-input" placeholder="Placeholder" className="max-w-xs" />
						<Input aria-label="Disabled input" disabled value="Disabled" readOnly className="max-w-xs" />
						<Textarea aria-label="Textarea" placeholder="Textarea" className="max-w-xs" />
						<Select aria-label="Select" defaultValue="a" className="h-10 text-sm"><option value="a">Option A</option><option value="b">Option B</option><option value="c" disabled>Disabled</option></Select>
						<Select aria-label="Disabled select" disabled placeholder="Disabled" className="h-10 text-sm"><option value="a">Option A</option></Select>
					</Demo>
					<Demo title="Checkbox and Switch">
						<Checkbox aria-label="Checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
						<Checkbox aria-label="Disabled checkbox" disabled />
						<Switch aria-label="Switch" checked={checked} onCheckedChange={setChecked} />
						<Switch aria-label="Disabled switch" checked={false} disabled onCheckedChange={setChecked} />
					</Demo>
					<Demo title="Dialog, confirm dialog, Tooltip">
						<Dialog>
							<DialogTrigger asChild><Button variant="outline">Open dialog</Button></DialogTrigger>
							<DialogContent><DialogHeader><DialogTitle>Title</DialogTitle><DialogDescription>Description</DialogDescription></DialogHeader></DialogContent>
						</Dialog>
						<Button variant="destructive" onClick={() => void confirmDestructive("Delete this item?")}>Confirm</Button>
						<Tooltip label="Tooltip"><Button variant="outline">Hover me</Button></Tooltip>
					</Demo>
					<Demo title="Card">
						<Card className="w-full"><CardHeader><CardTitle>Card title</CardTitle><CardDescription>Description</CardDescription></CardHeader><CardContent><p className="text-sm text-fg">Content</p></CardContent></Card>
					</Demo>
					<Demo title="List">
						<List className="w-full rounded-3xl bg-surface-muted p-2"><ListRow>First</ListRow><ListRow>Second</ListRow></List>
					</Demo>
					<Demo title="Skeleton"><Skeleton className="h-4 w-32" /><div className="w-full"><SkeletonRows count={2} /><SkeletonRows count={2} compact /></div></Demo>
					<Demo title="ResizeHandle">
						<div className="relative h-16 rounded-md bg-surface-muted p-2 text-xs text-fg" style={{ width: 200 + width }}>Drag the right edge<ResizeHandle label="Resize demo" onResize={setWidth} /></div>
					</Demo>
				</Panel>

				<div id="patterns"><SectionHeading title="Patterns" /></div>
				<Panel className="divide-y divide-line-subtle">
					<Demo title="Panel">
						<Panel radius="2xl" padding="md" className="border border-line">2xl, md</Panel>
						<Panel className="border border-line">3xl, lg</Panel>
						<Panel padding="none" className="border border-line">none</Panel>
					</Demo>
					<Demo title="Headings"><PageHeader title="Page header" description="Description" /><SectionHeading title="Level 2" description="Description" /><SectionHeading level={3} title="Level 3" description="Description" /></Demo>
					<Demo title="SectionGroup and Section"><div className="w-full"><SectionGroup title="Group title" description="Related settings, one tile each."><Section title="First section" description="One setting.">Content</Section><Section title="Second section">Content</Section></SectionGroup></div></Demo>
					<Demo title="Field"><Field label="Field" htmlFor="gallery-field" hint="Hint"><Input id="gallery-field" /></Field><Field label="Spacing md" htmlFor="gallery-field-md" spacing="md"><Input id="gallery-field-md" /></Field></Demo>
					<Demo title="Alert">{tones.flatMap((tone) => (["inline", "banner"] as const).map((shape) => <Alert key={`${tone}-${shape}`} tone={tone} shape={shape}>{tone} {shape}</Alert>))}</Demo>
					<Demo title="InfoRow and EmptyState"><InfoRow><Archive className="h-4 w-4" /><span className="text-sm text-fg">Information</span></InfoRow><EmptyState>Nothing here.</EmptyState></Demo>
					<Demo title="Spinner and ProgressBar"><Spinner size="sm" /><Spinner /><Spinner size="lg" />{[0, 40, 100].map((value) => <ProgressBar key={value} value={value} aria-label={`Progress ${value}`} className="w-40" />)}</Demo>
					<Demo title="IconButton"><IconButton aria-label="Close"><X className="h-4 w-4" /></IconButton></Demo>
					<Demo title="DropdownMenu">
						{(["default", "raised"] as const).map((variant) => (
							<DropdownMenu key={variant}>
								<DropdownMenuTrigger asChild><Button variant="outline">{variant} menu</Button></DropdownMenuTrigger>
								<DropdownMenuContent variant={variant} align="start">
									<DropdownMenuItem>Action</DropdownMenuItem>
									<DropdownMenuItem disabled>Disabled</DropdownMenuItem>
									<DropdownMenuSeparator />
									<DropdownMenuLabel>Group</DropdownMenuLabel>
									<DropdownMenuItem icon={<Archive className="h-4 w-4" />}>With icon</DropdownMenuItem>
									<DropdownMenuCheckboxItem checked={checked} onCheckedChange={setChecked}>Checkbox item</DropdownMenuCheckboxItem>
									<DropdownMenuSub>
										<DropdownMenuSubTrigger>Submenu</DropdownMenuSubTrigger>
										<DropdownMenuSubContent variant={variant}><DropdownMenuItem>Nested</DropdownMenuItem></DropdownMenuSubContent>
									</DropdownMenuSub>
									<DropdownMenuItem destructive>Delete</DropdownMenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
						))}
					</Demo>
					<Demo title="Toolbar">
						<Toolbar aria-label="Buttons demo">
							<ToolbarButton label="Archive" icon={<Archive className="h-4 w-4" />} count={2} />
							<ToolbarDivider />
							<ToolbarButton label="Delete" destructive icon={<Trash2 className="h-4 w-4" />} />
							<ToolbarButton label="Disabled" disabled icon={<X className="h-4 w-4" />} />
						</Toolbar>
						<Toolbar aria-label="Overflow demo" className="w-40 resize-x overflow-hidden">
							<ToolbarOverflow
								moreLabel="More actions"
								actions={["One", "Two", "Three", "Four", "Five"].map((label, index) => ({ id: label, label, icon: <Archive className="h-4 w-4" />, onSelect: () => {}, group: index < 2 ? "primary" : "secondary" }))}
							>
								<DropdownMenuItem>Always in menu</DropdownMenuItem>
							</ToolbarOverflow>
						</Toolbar>
					</Demo>
				</Panel>
			</main>
		</div>
	);
}
