# Mailflare design system

Import everything from `@/design-system`. Icons come from `@/components/icons`. Class merging is `cn()` from `@/lib/utils`.

```
src/design-system/
  tokens/      theme.css (colours, source of truth), index.ts (scales, z layers)
  primitives/  smallest building blocks
  patterns/    composed from primitives
  gallery/     development-only style guide (/design)
  lint/        Oxlint rules
  index.ts     the only public entry point
```

`src/components/ui/*` are compatibility re-exports for older imports. Do not add to them.

If nothing here fits, extend this folder and this file. Do not build one-off UI in a screen.

## Tokens

### Colour

Use as `bg-*`, `text-*`, `border-*`, `divide-*`, `ring-*`, `outline-*`. Dark mode is automatic: do not add `dark:` colour variants.

| Group | Purpose | Tokens |
| --- | --- | --- |
| Surfaces | Backgrounds | `canvas` (app), `canvas-hover`, `accent-surface`, `surface` (panels), `surface-subtle`, `surface-muted` (hover), `surface-strong` |
| Text | Hierarchy | `fg` (titles), `fg-body`, `fg-secondary`, `fg-muted` (help), `fg-subtle` (disabled), `on-fill` (on `primary`) |
| Lines | Borders, dividers | `line`, `line-subtle`, `line-strong` |
| Brand | Actions | `primary`, `primary-hover` (fills); `accent`, `accent-strong` (text); `accent-tint`, `accent-selected`; `focus` |
| Status | Feedback | `danger`, `danger-strong`, `danger-tint`, `danger-line`; `warning`, `warning-tint`, `warning-line`; `success`, `success-accent` (icons), `success-tint`, `success-line` |

```tsx
<p className="mt-1 text-sm text-fg-muted">{description}</p>
```

### Scales (Tailwind's own)

| Group | Allowed steps | Example |
| --- | --- | --- |
| Spacing | 0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12 | `gap-3 px-4 py-3` |
| Radius | `md` fields, `lg` menus and alerts, `xl` buttons and info rows, `2xl`/`3xl` panels, `full` | `rounded-3xl` |
| Type | `xs`–`3xl`; `font-medium`, `font-semibold` | `text-sm font-medium` |
| Shadow | `sm`, `lg`, `xl`, `2xl` | `shadow-lg` |
| Breakpoints | `sm`, `md`, `lg`, `max-md`, `max-sm`; phones are below 768px | `max-md:hidden` |
| Motion | `duration-200`, `duration-300`; `easeEmphasized` | `transition-colors duration-200` |
| Layers | `zLayer.menu`, `menuRaised`, `menuTop`, `tooltip`, `select`, `confirm` | `cn(zLayer.menu, "…")` |

## Primitives

All forward native props and `className` unless noted.

### AppIcon
An app's icon image, as shown on the Launcher and the apps menu. Decorative: put the app's name next to it.

| Prop | Type |
| --- | --- |
| `src` | `string`, the app's `icon` from `/api/apps` |

```tsx
<AppIcon src="/app-icons/app-email.png" />
```

### Button
Clickable action.

| Prop | Type | Default |
| --- | --- | --- |
| `variant` | `default` \| `outline` \| `ghost` \| `round` \| `destructive` \| `secondary` | `default` |
| `size` | `default` \| `sm` \| `lg` \| `roundedSM` \| `icon` \| `round` | `default` |
| `asChild` | `boolean` | `false` |

```tsx
<Button type="button" size="sm" onClick={copy}><Copy className="h-4 w-4" />{t("source.copy")}</Button>
```

### Input / Textarea
Text fields. Native props.

```tsx
<Input id="template-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required />
<Textarea id="template-content" rows={8} required />
```

### Label
Accessible field label (Radix). Props: `htmlFor`.

```tsx
<Label htmlFor="template-title">{t("template.title")}</Label>
```

### Select
Dropdown with the native `<option>` API.

| Prop | Type |
| --- | --- |
| `value` / `defaultValue` | `string` \| `number` |
| `onChange` | `(event) => void`, reads `event.target.value` |
| `containerClassName`, `placeholder`, `disabled`, `required`, `name` | |
| `valuePrefix` | `ReactNode`, shown before the selected label in the closed field only |

```tsx
<Select value={value} onChange={(event) => setValue(event.target.value)} aria-label="Retention"><option value="30">30</option></Select>
```

### Checkbox
Native checkbox. Native input props except `type`.

```tsx
<Checkbox checked={useAllDomains} onChange={(event) => setUseAllDomains(event.target.checked)} />
```

### Radio
Native radio button. Native input props except `type`; options of one choice share a `name`.

```tsx
<Radio name="ends" checked={ends === "never"} onChange={() => setEnds("never")} />
```

### Switch
On/off toggle.

| Prop | Type |
| --- | --- |
| `checked` | `boolean` |
| `onCheckedChange` | `(checked: boolean) => void` |
| `disabled` | `boolean` |

```tsx
<Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Enabled" /> {/* size="sm" for a compact one */}
```

### Dialog, DialogTrigger, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogDescription
Modal with focus trap and Escape (Radix). `DialogContent` already limits its height and scrolls.

| `DialogContent` prop | Type | Default |
| --- | --- | --- |
| `showCloseButton` | `boolean` | `true` |
| `closeLabel`, `closeClassName`, `overlayClassName` | `string` | |

```tsx
<Dialog open={open} onOpenChange={onOpenChange}>
	<DialogContent>
		<DialogHeader><DialogTitle>{t("template.new")}</DialogTitle></DialogHeader>
	</DialogContent>
</Dialog>
```

### confirmDialog, confirmDestructive, alertDialog, ConfirmDialogHost
Awaitable replacements for `window.confirm` and `alert`. Argument: a message string or `{ message, title, confirmLabel, cancelLabel, destructive, requireText }`. The host is mounted once already.

```tsx
if (!(await confirmDestructive(message))) return;
```

### Tooltip
Hover and focus hint.

| Prop | Type | Default |
| --- | --- | --- |
| `label` | `string` | |
| `placement` | see `TooltipProps` | `auto` |

```tsx
<Tooltip label={label}><Button variant="round" size="round" aria-label={label}>{icon}</Button></Tooltip>
```

### Badge
Small status label. `variant`: `success` \| `warning` \| `default` \| `secondary` \| `outline`.

```tsx
<Badge variant="outline" className="gap-1">{label}</Badge>
```

### Card, CardHeader, CardTitle, CardDescription, CardContent
Section with a top border. For a white rounded box use `Panel`.

```tsx
<Card><CardContent className="pt-6">{form}</CardContent></Card>
```

### List, ListRow
Stacked rows with rounded outer corners. `ListRow` takes `asChild`.

```tsx
<List><ListRow asChild><Link href={href}>{name}</Link></ListRow></List>
```

### Skeleton, SkeletonRows
Loading placeholders. `SkeletonRows`: `count` (5), `compact`.

```tsx
<Skeleton className="h-4 w-32" />
```

### ResizeHandle
Column resize handle. Props: `label`, `onResize(delta)`, `onResizeStart`, `onResizeEnd`.

```tsx
<ResizeHandle label={label} onResize={resize} />
```

## Patterns

### Panel
White rounded container.

| Prop | Type | Default |
| --- | --- | --- |
| `radius` | `2xl` \| `3xl` | `3xl` |
| `padding` | `none` \| `md` \| `lg` | `lg` |
| `asChild` | `boolean` | `false` |

```tsx
<Panel asChild padding="none" className="overflow-x-auto"><section aria-label={title}>{table}</section></Panel>
```

### PageHeader
Page `h1` and description. Props: `title`, `description`, `className`.

```tsx
<PageHeader title={t("activity.title")} description={t("activity.description")} />
```

### SectionHeading
Section title. Props: `title`, `description`, `level` (`2` \| `3`, default 2), `className`.

```tsx
<SectionHeading title={t("settingsPage.inbox.experience")} description={t("settingsPage.inbox.experienceDescription")} />
```

### PanelSection
Titled group inside a divided panel. Props: `title`, `description`, `children`, `id` (anchor target), `className`.

```tsx
<Panel className="divide-y divide-line-subtle">
	<PanelSection title={t("settingsPage.inbox.appearance")} description={t("settingsPage.inbox.appearanceDescription")}>
		<AppearanceSettings />
	</PanelSection>
</Panel>
```

### SettingRow
One setting as two columns: label and description left, control (input, select, switch) right, top-aligned; stacks on small screens. Props: `label`, `htmlFor`, `description`, `children`, `className`. Wrap several rows in `divide-y divide-line-subtle`. Admin General uses it.

```tsx
<SettingRow label="Link lifetime" htmlFor="days" description="Days a link works."><Input id="days" type="number" /></SettingRow>
```

Pass `wide` when the control (such as a textarea) should fill its column.

### EditableRow
A `SettingRow` for text: shows the value with an edit button; editing gives a field with Save and Cancel. `onSave` may reject to keep the row open with the message. `multiline` for a textarea.
```tsx
<EditableRow id="name" label="Name" value={name} onSave={rename} />
```

### SectionGroup, Section
A group of related settings. `SectionGroup` is a stack of `Section` tiles with an optional level-2 heading (`title`, `description`) above; the tiles sit 4px apart and only the outer corners of the stack are fully rounded. Each `Section` has its own title (`h3`) and optional description, a border under that header, then its content, so it can hold its own form. Both take `children`, `id`, `className`. A page is a stack of groups (`space-y-8`). Settings > Account > General (Language, Time zone) and the admin General page use it. For one panel with dividers use `Panel` and `PanelSection`.

```tsx
<div className="space-y-8">
	<SectionGroup>
		<Section title={t("general.attachments")} description={t("general.attachmentsDescribe")}>{rows}</Section>
		<Section title={t("general.drive")} description={t("general.driveHint")}>{rows}</Section>
	</SectionGroup>
</div>
```

### Field
Label, control, hint. Props: `label`, `htmlFor`, `hint`, `spacing` (`sm` \| `md`).

```tsx
<Field label={t("template.title")} htmlFor="template-title"><Input id="template-title" /></Field>
```

### Alert
Tinted message. `tone`: `danger` \| `warning` \| `success`. `shape`: `inline` (default) \| `banner`.

```tsx
<Alert tone="danger" role="alert">{error}</Alert>
```

### InfoRow
Icon-and-text row on a subtle background. `asChild`.

```tsx
<InfoRow asChild><label><Checkbox />{t("aliases.useAll")}</label></InfoRow>
```

### EmptyState
Centred empty message. `asChild`.

```tsx
<EmptyState asChild><td colSpan={4}>{t("activity.none")}</td></EmptyState>
```

### Spinner
Loader icon. `size`: `sm` \| `md` \| `lg`.

```tsx
<div className="flex items-center gap-2 text-sm text-fg-muted"><Spinner />{t("source.loading")}</div>
```

### ProgressBar
Determinate progress. `value` (0–100), `aria-label` required.

```tsx
<ProgressBar value={percent} aria-label={t("importPage.takeoutDataDrive")} />
```

### InfoHint
Info circle with extra detail. Descriptions are one sentence of at most 12 words; anything more goes in `info` on `SettingRow`, `EditableRow`, `SectionHeading` or `PanelSection`, or in `InfoHint` after a loose note.
```tsx
<InfoHint text="Saved in this browser." />
```

### ChoicePicker, Preview
Pick one of a few options by its picture (theme, layout). `Preview` draws a tiny app window: `tone` `auto|light|dark|system`, `layout` `message|columns|rows`. Below `md` it is a dropdown showing each option's picture and label.
```tsx
<ChoicePicker label="Theme" value={theme} onChange={setTheme} options={[{ value: "light", label: "Light", preview: <Preview tone="light" /> }]} />
```

### Table, TableAction
Table for lists of records, shaped like `List` (the /domains look): header bar with rounded top corners, then one white row per record with a small gap between rows. Place it on the page background, not on a white panel. Scrolls sideways on narrow screens (not with `stickyHeader`, which keeps the header row at the top of the scrolling page). Write plain `thead`/`tbody`/`tr`/`th`/`td` inside. Group closely related details in one cell. Row actions are `TableAction` (icon button with a tooltip; `name` identifies the row for screen readers).
```tsx
<Table><thead><tr><th>Name</th></tr></thead><tbody><tr><td>Laptop</td></tr></tbody></Table>
```

### IconButton
Round icon-only button. `aria-label` required. For the animated hover circle use `<Button variant="round" size="round">`.

```tsx
<IconButton aria-label={t("navigation.close")} onClick={onClose}><X className="h-4 w-4" /></IconButton>
```

### DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem
Action menu. Long menus scroll inside the viewport.

| Part | Props |
| --- | --- |
| `DropdownMenuContent` | `variant` `default` \| `raised` (above dialogs) |
| `DropdownMenuItem` | `icon`, `destructive` |
| `DropdownMenuCheckboxItem` | `checked`, `onCheckedChange` |
| `DropdownMenuLabel`, `DropdownMenuSeparator` | Group heading and rule |
| `DropdownMenuSub`, `DropdownMenuSubTrigger`, `DropdownMenuSubContent` | Submenu; trigger takes `icon`, content takes `variant` |

```tsx
<DropdownMenu>
	<DropdownMenuTrigger asChild><IconButton aria-label={label}>{icon}</IconButton></DropdownMenuTrigger>
	<DropdownMenuContent>
		<DropdownMenuLabel>{moveLabel}</DropdownMenuLabel>
		<DropdownMenuItem icon={folderIcon} onSelect={onMove}>{folderName}</DropdownMenuItem>
		<DropdownMenuSeparator />
		<DropdownMenuItem destructive onSelect={onDelete}>{deleteLabel}</DropdownMenuItem>
	</DropdownMenuContent>
</DropdownMenu>
```

### Toolbar, ToolbarButton, ToolbarDivider, ToolbarOverflow
Row of icon actions, such as the one above an email. `Toolbar` needs `aria-label`.

| Part | Props |
| --- | --- |
| `ToolbarButton` | `label` (name and tooltip), `icon`, `hint` (tooltip override), `destructive`, `count` (badge), `tooltipClassName` |
| `ToolbarOverflow` | `actions` (priority order; `id`, `label`, `icon`, `onSelect`, `group`, …), `moreLabel`, `children` (always in the menu), `disabled` |

```tsx
<Toolbar aria-label={label}>
	<ToolbarOverflow actions={actions} moreLabel={t("common.moreActions")}>
		<DropdownMenuItem onSelect={showSource}>{t("message.showOriginal")}</DropdownMenuItem>
	</ToolbarOverflow>
</Toolbar>
```

## Don't

Each of these exists in the codebase today.

| Don't | Do |
| --- | --- |
| Raw `<button className="rounded-full p-2 …">` | `<IconButton>` or `<Button>` |
| Raw `<input>`, `<textarea>`, `<select>` | `<Input>`, `<Textarea>`, `<Select>` |
| Import `@radix-ui/*` in a screen | `@/design-system` |
| `<Tooltip>` around `<Button variant="round">` in an action row | `<ToolbarButton>` |
| Copy menu item class strings | `<DropdownMenuItem icon>` |
| Copy `rounded-lg border border-red-100 bg-red-50 …` | `<Alert tone="danger">` |
| Copy `rounded-3xl bg-white p-6` | `<Panel>` |
| `bg-[#f6f8fc]`, `hover:bg-[#f2f6fc]`, `bg-[#eaf1fb]` | `bg-canvas`, `hover:bg-canvas-hover`, `bg-accent-surface` |
| New one-off blue-grays (`#f0f4f8`, `#f7f9fc`) | A surface token |
| `bg-muted` (generates no CSS) | `bg-surface-muted` |
| `text-neutral-500` | `text-fg-muted` |
| `bg-white` on `<Button variant="outline">` | Already white |
| `max-h-[calc(100vh-4rem)] overflow-y-auto` on a new `DialogContent` | Already limited |
| New `z-[…]` values | `zLayer` |

## Dark mode caveat

`globals.css` styles some **class names** under `.dark` (`.text-white`, `.bg-blue-600`, hex backgrounds). When replacing raw classes, use the matching token: `bg-blue-600` becomes `bg-primary`, never `bg-accent`. White text on a `bg-neutral-900` chip flips in dark mode only with the raw classes; keep them there.

## Not covered yet

`DialogFrame` (one use), app-shell pieces (sidebar scaffold, page skeletons) stay in `src/components`.
