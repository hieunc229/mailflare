# Design system audit (Phase 0)

Counts are regex matches over `src/` (excluding `db`, `lib/i18n`, `lib/migrations` for style counts). They include variant-prefixed classes. Treat them as close estimates, not AST-exact. Nothing was built or rendered.

## 1. Stack

| Area | Finding |
| --- | --- |
| Framework | Next.js 16 App Router, React 19; built with vinext (Vite) for Workers, `next build` for Node and Vercel |
| Styling | Tailwind CSS 4.3, CSS-first (`src/app/globals.css`, 524 lines); one SCSS file (`components/agent/style.scss`) |
| Components | shadcn-style files in `src/components/ui/` (`components.json`, new-york); Radix (dialog, dropdown-menu, label, select, slot); `cva`, `clsx`, `tailwind-merge` via `cn()` |
| Icons | Hugeicons wrapped by `components/icons.tsx` (153 importers, no other direct import) |
| Toasts | `react-hot-toast`, 11 importers, 4 separate `<Toaster>` mounts |
| Repo | Single package; `package-lock.json` and `yarn.lock` both present; CI uses npm |
| Lint | Oxlint through `vp lint` (`lint.config.ts`), run in CI (`checks.yml`). No Stylelint, no pre-commit hook |
| Tests | `node:test` in `tests/`, 2 Playwright specs. No screenshot comparison |
| Existing design docs | No Storybook or design doc. Encoded decisions: comments in `globals.css`, "UI is Tailwind v4 + shadcn" in `CLAUDE.md` |

## 2. Colors

### How theming works (constrains every later phase)

- Screens use the Tailwind palette directly. Dark mode **remaps palette variables** under `.dark`.
- `:root` overrides `--color-neutral-500` to `#6b6b6b` (dark: `#a8aeb4`).
- Dark mode also has **class-name selectors**: `.dark .bg-blue-600` (and other `-600`/`-700` fills), `.dark .text-white`, `.dark .bg-neutral-900.text-white`, `.dark .bg-[#…]`, `.page-flush :is(.bg-white.p-6, .bg-white.p-5)`. **Renaming a class silently breaks dark mode or mobile layout** unless the selector moves with it.
- Of the `:root` variables, only `--background` and `--foreground` are mapped into `@theme`. `--card`, `--muted`, `--border` have no utility; `--primary` is used by 2 arbitrary classes in one file.

### Palette families (class matches)

neutral 1936, blue 353, red 305, amber 173, green 98, orange 8, emerald 6, violet 5, teal 4, sky 4, pink 3, rose 3, cyan 3, gray 2, purple 1, yellow 1, stone 1.

### Text

| Value | Uses | Role |
| --- | --- | --- |
| neutral-500 | 629 | muted |
| neutral-900 | 261 | strong |
| neutral-600 | 159 | secondary |
| red-600 | 128 | danger |
| neutral-700 | 123 | body |
| white | 71 | on fill |
| blue-700 | 67 | accent / link |
| red-700 | 65 | danger on tint |
| neutral-800 | 61 | drift (between 700 and 900) |
| neutral-400 | 41 | subtle / disabled |
| blue-600 | 37 | accent |
| amber-700 | 28 | warning |
| green-700 | 25 | success |
| amber-900 / green-600 / green-800 / amber-800 | 19 / 16 / 12 / 12 | status drift |
| neutral-300, blue-900, red-800, neutral-950 | 9, 9, 8, 7 | rare |

### Background

| Value | Uses | Role |
| --- | --- | --- |
| white | 266 | surface |
| neutral-100 | 143 | hover / fill |
| neutral-50 | 107 | subtle surface |
| red-50 | 56 | danger tint |
| blue-600 | 54 | primary fill |
| neutral-200 | 50 | pressed / track |
| blue-50 | 34 | accent tint |
| amber-50 | 32 | warning tint |
| blue-100 | 29 | selected |
| green-50 | 19 | success tint |
| `#f6f8fc` (arbitrary) | 22 | app canvas (equals `--background`) |

### Border and divider

neutral-200 160, neutral-100 53 (+34 `divide-neutral-100`), red-100 23, blue-600 17, amber-100 13, neutral-300 12, blue-500 12, amber-200 11, red-200 8, blue-400 8, blue-200 7, green-100 7.

### Focus

Rings: blue-500 7, blue-600 6, white 5, neutral-300 4. Focus borders: blue-500 8, blue-400 7, blue-600 10 (`focus` + `focus-visible`). Three blues and two techniques (ring, border).

### Hardcoded colors in components

| Class | Uses | Dark remap | Maps to |
| --- | --- | --- | --- |
| `bg-[#f6f8fc]` | 22+ | yes | canvas |
| `hover:bg-[#f2f6fc]` | 7 | yes (defined twice; `#35363a` wins) | canvas hover |
| `bg-[#eaf1fb]` | 3 | yes | accent surface |
| `bg-[#f0f4f8]` | 3 | **no** | invite card only |
| `bg-[#f7f9fc]`, `#eef3fb`, `#f1f4fa`, `#f0f3f9`, `hover:#e6ecf6` | 1 each | yes | near-duplicates |
| `bg-[rgb(255_255_255/0.15)]` | 3 | n/a | Drive selection bar |
| `#202124` / `#e8eaed` in `drive-preview.tsx` | 3 | fixed on purpose | leave |

Data colors, **not** design tokens (leave as is): `lib/avatar-colors.ts`, `lib/folders/colors.ts` and `color-keys.ts`, `lib/calendar/colors.ts`, `calendar/utils.ts`, email HTML in `invite` route, `manifest.ts` and `layout.tsx` theme colors.

## 3. Typography

- Family: Geist Sans everywhere (`body`, `pre`, `.text`). `font-mono` (20) uses the Tailwind default because the theme key is `--no-font-mono`.
- Sizes: sm 836, xs 411, 2xl 46, base 45, 3xl 32, lg 27, xl 22, 4xl–7xl 5. Arbitrary: 11px 18, 10px 9, 15px 5, 12px 3 (same as xs), 9px 3, 13px 2.
- Weights: medium 324, semibold 200, normal 19, bold 1.
- Line height: `leading-5` 55, 6 9, none 6, 4 5, others ≤3. Tracking: wide 26, tight 5.

Recurring text styles:

| Style | Classes | Exact repeats |
| --- | --- | --- |
| Page title | `text-2xl md:text-3xl font-medium text-neutral-900` | 22 |
| Section title (xl) | `text-xl font-semibold text-neutral-900` | 11 |
| Card title | `text-base font-semibold text-neutral-900` | 21 |
| Row title | `text-sm font-semibold text-neutral-900` | 21 |
| Field label | `block text-sm font-medium text-neutral-900` | 16 (+9 with 700) |
| Help text | `mt-1 block text-sm text-neutral-500` | 16 |

## 4. Spacing, radius, shadow, breakpoints, z-index, motion

- **Spacing** (3588 matches, stock 4px scale): 2 (848), 3 (743), 4 (646), 1 (428), 6 (239), 5 (170), 0 (109), 0.5, 1.5 (91 each), 8 (49), 2.5 (35). One-offs: 1.25, 4.5, 34, 36.
- **Control sizes**: h/w 4 (316/279), 5, 10, 3, 9, 3.5, 8, 11, 7.
- **Arbitrary sizes**: 178 uses, 107 distinct. Mostly layout (safe-area, dialog widths, `calc`). `max-h-[calc(100vh-4rem)]` 14.
- **Radius**: full 222, lg 150, 2xl 114, xl 93, md 84, 3xl 57 (+24 `t-3xl`), bare `rounded` 44. Arbitrary: 22px, 1.75rem, 2rem, 28px, 18px (≤3 each).
- **Shadow**: lg 30, sm 28, xl 17, none 13, 2xl 12, bare 6, 2xs 4, md 2, one arbitrary. Tint `shadow-neutral-200/50` 17.
- **Breakpoints**: `sm:` 159, `md:` 159, `max-md:` 146, `lg:` 54, `max-sm:` 15. JS/CSS mobile cut-off is 767px.
- **Z-index** (ad hoc): 0–50 (z-50 16, z-10 25, z-30 10, z-40 7, z-20 6), then 60, 70, 90 (4), 100 (7), 110, 120, 130 (5), 200 (5), 300 (2), 301, 400 (2). Observed layers: menus 50/130/200, tooltip 100, select 300, confirm 400.
- **Motion**: duration 200 (13), 300 (9), 100 (2), 150 (1); ease-out 9, ease-in-out 8, `cubic-bezier(0.2,0.8,0.2,1)` (2 classes plus the CSS sheets). Keyframes: 120–360ms in `globals.css`.

## 5. Existing components

| Component | File | JSX sites / files | API |
| --- | --- | --- | --- |
| Button | `ui/button.tsx` | 323 / 120 | variant: default, outline, ghost, round, destructive, secondary; size: default, sm, lg, roundedSM, icon, round; `asChild` |
| Input | `ui/input.tsx` | 128 / 64 | native props |
| Label | `ui/label.tsx` | 128 / 47 | Radix Label |
| Skeleton, SkeletonRows | `ui/skeleton.tsx` | 124 / 21 | `count`, `compact` |
| Tooltip | `ui/tooltip.tsx` | 57 / 20 | `label`, `placement` |
| Select | `ui/select.tsx` | 48 / 33 | native `<option>` API |
| Dialog family | `ui/dialog.tsx` | 42 / 36 | close label/class, `showCloseButton` |
| Checkbox | `ui/checkbox.tsx` | 42 / 20 | native props |
| Switch | `ui/switch.tsx` | 32 / 24 | `checked`, `onCheckedChange` |
| Card family | `ui/card.tsx` | 29 / 14 | none (a top-border section, usually overridden to a white panel) |
| Badge | `ui/badge.tsx` | 20 / 9 | success, default, secondary, outline |
| confirmDialog / Destructive / alert | `ui/confirm-dialog.tsx` | 86 calls / 32 | imperative |
| Textarea | `ui/textarea.tsx` | 8 / 7 | native props |
| List, ListRow | `ui/list.tsx` | 5 / 5 | `asChild` |
| ResizeHandle | `ui/resize-handle.tsx` | 2 / 2 | resize callbacks |
| MessageActionMenu(+Item) | `message-actions/action-menu.tsx` | feature-local | label, trigger, destructive |
| DialogFrame | `dialog-frame.tsx` | 1 | `label`, `onClose` (below the 2-use bar) |
| Page skeletons, sidebar scaffold | `components/*` | 2–8 importers | app-shell pieces |

Button usage: variant default 117, outline 107, ghost 45, round 39, destructive 5, secondary 2; size default 168, sm 109, round 39, icon 4, lg 2. `roundedSM` appears unused.

## 6. Duplicates and drift

| Pattern | Evidence |
| --- | --- |
| Raw `<button>` | 187 in 67 files outside `ui/`: ~25 round icon, ~24 menu/list row, ~23 link-like, ~17 primary-like, ~10 outline-like, ~88 other. Worst: booking editor 21, calendar 14, agent panel 13, compose 11 |
| Raw fields | `<input>` 18, `<textarea>` 5, `<select>` 2 (`message-invite-card.tsx` is the main one), `<label>` 85 in 42 files |
| Dropdown menus | 16 `DropdownMenu.Root` in 15 files, no `ui/` wrapper; panels vary in z (50/130/200), radius (lg/xl), padding (1/1.5/2), shadow (lg/xl) |
| Modals | Radix Dialog (36 files), `DialogFrame` (1), hand-built `fixed inset-0` in 9 files |
| Panel/card | `rounded-3xl bg-white p-6` family ~35, `rounded-2xl bg-white` family ~19, `Card` overridden |
| Alerts | Red: 2xl+medium 11, lg 9, lg+red-200 2. Amber lg 10. Green lg 3, 2xl borderless 4. No component |
| Info row | `flex items-start gap-3 rounded-xl bg-neutral-50 p-4` 16 |
| Empty cell | `px-4 py-8 text-center text-neutral-500` 10 |
| Progress bar | `h-1.5 … rounded-full` 9, three track colors |
| Spinner | `animate-spin` 19, sizes 3–6 |
| Pill button | `h-11 w-full rounded-full px-6 active:scale-[0.98]` 13 on `Button` |
| Field styling | 50/128 `Input` and 48/48 `Select` pass their own classes (22 distinct for Select) |
| Redundant overrides | `bg-white` on Button 15; `max-h-[calc(100vh-4rem)] overflow-y-auto` on dialogs, while `DialogContent` already caps height |
| Focus styles | Button ring (no color set), Input border blue-600, Textarea ring neutral-400, Switch/Checkbox ring blue-600, Select outline blue-600 |
| Tables | 9 raw `<table>` in 8 files |

Stale doc: `CLAUDE.md` says `DialogContent` sets no max height; it now sets `max-h-[calc(100dvh-2rem)]`.

Possible existing bugs (not to be fixed by this work without approval): `bg-[#f0f4f8]` has no dark remap; `bg-muted` in `agent/calendar-review/page.tsx` generates no style.

## 7. Proposed token set

Mechanism: `@theme inline` in one CSS file imported by `globals.css`. Each token points at the palette variable, so the dark remap keeps working.

| Token (utility suffix) | Value | Replaces |
| --- | --- | --- |
| `canvas` | `var(--background)` | `bg-[#f6f8fc]` |
| `canvas-hover` | `#f2f6fc` | `hover:bg-[#f2f6fc]` |
| `accent-surface` | `#eaf1fb` | `bg-[#eaf1fb]` |
| `surface` | white | `bg-white` |
| `surface-subtle` | neutral-50 | |
| `surface-muted` | neutral-100 | |
| `surface-strong` | neutral-200 | |
| `fg` | neutral-900 | |
| `fg-body` | neutral-700 | |
| `fg-secondary` | neutral-600 | |
| `fg-muted` | neutral-500 | |
| `fg-subtle` | neutral-400 | |
| `on-fill` | white (stays white in dark) | `text-white` |
| `line` | neutral-200 | |
| `line-subtle` | neutral-100 | |
| `line-strong` | neutral-300 | |
| `primary` / `primary-hover` | blue-600 / blue-700 fills (fixed in dark) | |
| `accent` / `accent-strong` | blue-600 / blue-700 text | |
| `accent-tint` / `accent-selected` | blue-50 / blue-100 | |
| `focus` | blue-600 | |
| `danger`, `danger-strong`, `danger-tint`, `danger-line` | red 600, 700, 50, 100 | |
| `warning`, `warning-tint`, `warning-line` | amber 700, 50, 100 | |
| `success`, `success-tint`, `success-line` | green 700, 50, 100 | |

Naming note: `primary` and `accent` are split because dark mode treats blue fills and blue text differently.

**Not renamed** (keep Tailwind's scale, document the allowed steps):

- Spacing: 0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12.
- Radius: md (fields), lg (menus, alerts), xl (buttons, info rows), 2xl and 3xl (panels), full.
- Type: xs, sm, base, lg, xl, 2xl, 3xl; weights medium, semibold.
- Shadow: sm, lg, xl, 2xl. Breakpoints: stock. Duration: 200, 300.

Reason: these are already semantic scales, and custom names would need `tailwind-merge` configuration, or `cn()` overrides stop resolving.

**New names** only where the value has no scale: z layers (`menu` 50, `menu-raised` 130, `menu-top` 200, `tooltip` 100, `select` 300, `confirm` 400) and easing `emphasized` = `cubic-bezier(0.2,0.8,0.2,1)`.

Near-duplicates (neutral-800, the five one-off blue-grays, amber/green 800–900, 11px/10px text) stay raw and are listed as deviations.

## 8. Proposed components, in priority order

1. **Promote as is**: Button, Input, Label, Select, Dialog family, Checkbox, Switch, Textarea, Tooltip, confirm dialogs.
2. **Promote as is**: Badge, Card, List, Skeleton, ResizeHandle.
3. **Extract (exact class repeats)**: Panel, PageTitle / SectionHeading, Field (label + help), Alert (tones and the two radius forms as props).
4. **Extract**: DropdownMenu (from `MessageActionMenu`, variants for the existing panel styles), IconButton (the 2–3 identical raw forms).
5. **Extract**: InfoRow, EmptyState, ProgressBar, Spinner.
6. **Later**: Table (markup differs per screen; needs a closer comparison).

## 9. Old value → token (implemented)

| Old | New |
| --- | --- |
| `bg-[#f6f8fc]` | `bg-canvas` |
| `hover:bg-[#f2f6fc]` | `hover:bg-canvas-hover` |
| `bg-[#eaf1fb]` | `bg-accent-surface` |
| `bg-white` | `bg-surface` |
| `bg-neutral-50 / 100 / 200` | `bg-surface-subtle / -muted / -strong` |
| `text-neutral-900 / 700 / 600 / 500 / 400` | `text-fg / -body / -secondary / -muted / -subtle` |
| `text-white` | `text-on-fill (not on dark chips)` |
| `border-neutral-200 / 100 / 300` | `border-line / -subtle / -strong` |
| `bg-blue-600 / 700` | `bg-primary / -hover` |
| `text-blue-600 / 700` | `text-accent / -strong` |
| `bg-blue-50 / 100` | `bg-accent-tint / -selected` |
| `text-red-600 / 700` | `text-danger / -strong` |
| `bg-red-50, border-red-100` | `bg-danger-tint, border-danger-line` |
| `text-amber-700, bg-amber-50, border-amber-100` | `text-warning, bg-warning-tint, border-warning-line` |
| `text-green-700 / 600` | `text-success / -accent` |
| `bg-green-50, border-green-100` | `bg-success-tint, border-success-line` |

`z-*` and the emphasized easing are TypeScript constants (`zLayer`, `easeEmphasized`), not theme keys, so `cn()` keeps resolving overrides.

Not consolidated (kept raw, lint warns): neutral-800/950, the other blue-gray hex values, amber/green 800–900, arbitrary text sizes.

## 10. Results after Phases 1–6

- Lint warnings: 2268 palette color, 212 raw element, 78 arbitrary value, 47 hardcoded color, 470 restricted import (239 files). Migrated files: 0 errors. The 3 lint errors in the repo predate this work.
- Style check in the dev gallery: 32 old/new class pairs computed identical in light and dark; `canvas-hover` matches in both.
- Production builds (vinext and Node): no gallery code or `/design` route found in the output.
- Migrated: settings inbox page, admin activity page, message source dialog. These were not viewed while signed in.
