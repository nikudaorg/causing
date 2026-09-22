# Design

<!-- impeccable:design-schema 1 -->

## World

The graphical railway timetable (Ibry/Marey, 1846–1885): a printed sheet ruled by time. Fine rules every ten minutes, heavier rules on the hour, the heaviest at midnight; station names in condensed engraved capitals down the left; train runs drawn as ink lines across the grid, the express picked out in red. Everything on this sheet is located in time first and named second.

Causing borrows the grammar literally because its subject is the same: things located on a time axis, and lines that connect a cause at one hour to an effect at a later one.

Mode for every current surface: Operate. Familiar affordances, dense but calm, one authored moment (the sweep of the "now" rule).

## Palette (Restrained: neutrals + rulings + one accent)

Light (the printed sheet, daylight):
- `--paper` #f7f6f2 page plane · `--sheet` #fdfcfa panels and keys
- `--ink` #16161a primary text · `--ink-2` #52535c secondary · `--ink-3` #666975 muted (≥ 4.5:1 on paper; used for 10–12px labels)
- `--rule` #e2e5ec 10-minute rule · `--rule-hour` #c3c9d6 hour rule · `--rule-day` #6f7a94 day rule
- `--wash` #edf0f6 selection/hover wash (a tint of the rulings)
- `--express` #c2311c accent: the now-rule, primary action, focus ring. `--express-ink` #a3260f for accent text on light.

Dark (the sheet at night, phone on the couch):
- `--paper` #121318 · `--sheet` #1a1b22
- `--ink` #ecebe6 · `--ink-2` #b4b3ab · `--ink-3` #8a8a91
- `--rule` #23252e · `--rule-hour` #363a48 · `--rule-day` #6a7390
- `--wash` #22252f
- `--express` #ef6f58 · `--express-ink` #f38a76

Both follow `prefers-color-scheme` and a manual `data-theme` override. Accent is never used as decoration; it marks now, the primary action, and focus.

Data colors follow the dataviz reference palette (`src/styles/tokens.css`): effect direction is diverging blue (#2a78d6 light / #3987e5 dark) for increases and orange (#eb6834 / #d95926) for decreases, with the neutral gray midpoint. Series identity when needed uses the fixed categorical order. Status colors are reserved for compliance/error states and always ship with an icon or word.

## Type

- UI and body: Archivo (variable), 400/500/600. Sizes on a fixed rem scale: 12, 13, 14 (base), 16, 18, 22, 28. Line-height 1.4 for UI, 1.55 for prose.
- Timetable voice: Archivo Narrow, uppercase, tracking 0.06em, for factor keys, axis ticks, day headers, and section kickers. This is the "station name" register and is used only where the world would use it: labels on the grid, not in prose.
- Numbers on axes and in tables: `font-variant-numeric: tabular-nums`. Hero and stat values use proportional figures.

## Composition

- The sheet is ruled: hairline (1px) `--rule` lines, never dashed. Panels sit flush; the grid reads through.
- Spacing scale: 4, 8, 12, 16, 24, 32, 48. More space above a heading than below.
- Mobile: bottom tab rail (Log, History, Findings, Ask, Lab). Desktop (≥ 900px): left rail with the same items, content column max 1040px.
- Time runs left→right on wide screens (≥ 900px) as the Marey sheet: factors as stations down the left in condensed capitals, ten-minute rules faint, hour rules heavier, noon and midnight heaviest; moments are ticks, spans are runs, ratings are dots joined into a line within their row. On phones time runs top→bottom as a single strip with hour and half-hour rules. The now-rule is `--express`, 2px, with a small triangular pointer, in both orientations.
- The express red marks exactly three things: the now-rule, the one primary action on a screen, and focus. A screen never has more than one express-filled button; lists of actions use the secondary button.
- Findings are rows on one ruled sheet with a shared legend, not a stack of cards; every lag chart shares the same nine-bin axis so bars align down the page.
- Keys (factor tiles): sheet surface, 1px `--rule-hour` border, 6px radius, condensed uppercase label, kind glyph, today's count. Active/press: `--wash` fill, border `--ink`. Interval running: express border and a live elapsed readout.
- Radius: 6px for controls, 10px for sheets. No pill buttons except scale chips.
- Shadows only on floating layers (toast, sheet): `0 8px 24px -12px rgb(0 0 0 / 0.35)`.

## Motion

- 160–220ms, ease-out `cubic-bezier(0.2, 0, 0, 1)`. State changes only.
- One authored moment: the now-rule advances every minute and a logged entry draws onto the strip from the now-rule (a 220ms slide along the time axis).
- `prefers-reduced-motion`: no slide, instant placement.

## Copy

Plain, precise, unhyped. Effects always carry sample size and uncertainty. Evidence grade words: "randomized", "adjusted", "correlation". Never "proven".

## Do not

- No cards-with-icons scaffolds, no progress rings, no streaks, no confetti.
- No accent on inactive states. No gradient text. No colored border-left bars.
- No modals for logging. Everything logs inline.
