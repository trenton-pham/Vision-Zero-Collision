---
name: Seattle Collision Dashboard
description: Monochrome public dashboard for Seattle's collision record. Neutral grays and Geist carry the interface, and the yellow-to-brick ramp is the only color.
colors:
  paper: "#f5f5f5"
  rail: "#fafafa"
  surface: "#ffffff"
  sunk: "#efefef"
  ink: "#0a0a0a"
  ink-2: "#525252"
  ink-3: "#6b6b6b"
  rule: "#e5e5e5"
  rule-strong: "#8a8a8a"
  accent-soft: "#ebebeb"
  network: "#808080"
  ramp-1: "#e9c85e"
  ramp-2: "#e5a10e"
  ramp-3: "#dd7800"
  ramp-4: "#cd4e00"
  ramp-5: "#af2f02"
  ramp-6: "#88201b"
  count-1: "#dadada"
  count-2: "#bdbdbd"
  count-3: "#9b9b9b"
  count-4: "#767676"
  count-5: "#4f4f4f"
  count-6: "#262626"
  night-paper: "#0a0a0a"
  night-rail: "#111111"
  night-surface: "#171717"
  night-sunk: "#1f1f1f"
  night-ink: "#fafafa"
  night-ink-2: "#c4c4c4"
  night-ink-3: "#a3a3a3"
  night-rule: "#2a2a2a"
  night-rule-strong: "#737373"
  night-accent-soft: "#2a2a2a"
  night-network: "#7a7a7a"
  night-ramp-1: "#625114"
  night-ramp-2: "#885c00"
  night-ramp-3: "#b36300"
  night-ramp-4: "#db6b25"
  night-ramp-5: "#f77c56"
  night-ramp-6: "#fe9c8c"
  night-count-1: "#2e2e2e"
  night-count-2: "#474747"
  night-count-3: "#666666"
  night-count-4: "#8c8c8c"
  night-count-5: "#b8b8b8"
  night-count-6: "#ededed"
typography:
  display:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "clamp(2.625rem, 3.9vw, 4.25rem)"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.045em"
  headline:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  numeral-hero:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.04em"
    fontFeature: "tnum"
  numeral:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "tnum"
  body:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
  label:
    fontFamily: "Geist Variable, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.35
rounded:
  control: "22px"
  card: "24px"
  nested: "10px"
  bar: "2px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  hero: "32px"
components:
  button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "44px"
    padding: "0 16px"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
    height: "44px"
    padding: "0 16px"
  select:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "44px"
  segment:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    height: "44px"
    padding: "0 18px"
  segment-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  nav-item:
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    height: "44px"
    padding: "0 14px"
  nav-item-current:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "24px"
  card-featured:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.card}"
    padding: "24px"
  metric-tile:
    backgroundColor: "{colors.sunk}"
    textColor: "{colors.ink}"
    rounded: "{rounded.nested}"
    padding: "14px 16px"
  note:
    backgroundColor: "{colors.sunk}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.nested}"
    padding: "10px 14px"
---

# Design System: Seattle Collision Dashboard

## Overview

The interface is neutral gray, and Geist sets its text. The yellow-to-brick ramp is the only color, and it always means severity burden. Color on the screen is therefore data.

`frontend/src/styles/tokens.css` holds the values that the browser uses. This file explains them. If the two disagree, the CSS is right and this file needs a fix.

**Pages.** The Overview at `/` is for reading. It has one headline, one drawing, four figures, and three observation cards. Neighborhoods, Citywide, and Serious & fatal are for work. They hold white cards on a gray page, and their controls stay in place.

**Imagery.** The density drawing, the maps, and the charts are the imagery. The photographs behind the Overview are background only. Icons are thin line drawings.

## Colors

### Neutrals

| Token | Used for |
| --- | --- |
| `--paper` | The page, the header, and land on the maps |
| `--rail` | The navigation rail, and the header below 900 px |
| `--surface` | Cards, controls, and map buttons |
| `--sunk` | Metric tiles, notes inside a card, button hover, and parks on the maps |
| `--ink`, `--accent`, `--focus` | Headings, figures, selected controls, focus rings, density lines, and severe collisions |
| `--ink-2` | Secondary text, labels, and chart axes |
| `--ink-3` | The second line of the headline, placeholders, map place names, and collision counts in charts |
| `--rule` | Card borders, dividers, gridlines, and water on the maps |
| `--rule-strong` | Borders that identify a control, the second series in a chart, hatching, and major roads |
| `--accent-soft` | Hover, the highlighted search result, text selection, notes that sit on the page, and the featured card in the dark theme |
| `--network` | The High Injury Network line |

- In the light theme, `--ink-2` has at least 6.5:1 contrast on every neutral background. `--ink-3` has 4.89:1 on the page and 4.63:1 on `--sunk`. It drops to 4.47:1 on `--accent-soft`, so do not put small `--ink-3` text there.
- `--rule-strong` has at least 3:1 contrast on the page, on cards, and on `--sunk` in both themes. `--rule` does not, so never use it as the only edge of a control.

### Data ramps

- **Severity ramp** (`--ramp-1` to `--ramp-6`) colors the neighborhood map when it shows severity burden. `--ramp-5` alone draws burden in the trend chart and mean severity in the junction table. In the dark theme, higher burden is lighter, so it stands out from the background.
- **Count ramp** (`--count-1` to `--count-6`) colors the neighborhood map when it shows collisions, pedestrian-involved collisions, or fatalities.
- `sqrtRampStep` assigns the steps, with square-root spacing up to the current maximum. `sqrtRampStepFloor` gives the legend its lower bounds. Both use the same integer arithmetic.
- In each severity ramp, lightness changes in one direction, and neighboring steps differ by at least 0.06 in OKLCH lightness. The ramps cross several hues on purpose, so they fail the single-hue check in the palette validator.
- The palest light step has 1.49:1 contrast on the page. The page-colored edges between neighborhoods and the text beside the map make up for it.

### Rules

**Color means burden.** Never use the severity ramp for brand, decoration, hover, errors, or categories. Counts and density are gray. The severity legend in the rail appears only where the page uses the ramp or, on the Overview, introduces it.

**Read colors from tokens.** Interface CSS, SVG, and map paint use the tokens, so a theme change repaints the same elements. The theme follows the system setting until the reader picks one. Map code must read the tokens after the theme attribute changes. The arrow in the select is the one exception, because a data URI cannot read a token.

**Never use color alone.** Partial years are hollow, dashed, or hatched, and a note names them. Selected controls are filled. The selected neighborhood has an ink outline over a page-colored casing.

**Support forced colors.** Chart marks and selected controls stay visible in high-contrast mode.

## Typography

Geist is the only interface font. Place names on the maps use Noto Sans, which the map tile service provides. Geist is self-hosted through `@fontsource-variable/geist`, and the body sets `tabular-nums`. The `font` shorthand resets it, so set `font-variant-numeric` again after `font` on every figure. Hierarchy comes from size, weight, and the grays.

| Role | Style | Used for |
| --- | --- | --- |
| Display | 600, `clamp(2.625rem, 3.9vw, 4.25rem)`, -0.045em | The Overview headline. The first line is `--ink`, and the second is `--ink-3`. |
| Headline | 600, 2.25rem, -0.03em; 1.75rem on phones | Page titles |
| Section title | 600, 1.5rem, -0.02em | The inspector name, "What the records show", and findings in full-width cards |
| Card title | 600, 1.25rem, -0.02em | Other card headings |
| Large figure | 600, 3rem, -0.04em; 2.5rem on phones | Severity burden in the inspector, and the distance in the shift card |
| Card figure | 600, 2rem | Observation cards and trend percentages |
| Figure | 600, 1.375rem to 1.75rem | Overview readouts and metric tiles |
| Body | 400, 0.875rem to 1rem | Explanations. Notes are 0.8125rem. |
| Label | 500, 0.75rem to 0.8125rem, `--ink-2` | The name above a figure. Most legends use the same sizes at weight 400. |

Write labels in sentence case. Do not use all capitals or wide tracking.

## Layout

**Shell.** The rail is 232 px wide and holds the brand, the navigation, and up to three widgets: collision density, the data date, and severity burden. The header is 72 px high and holds the appearance menu and the year slider. At 1200 px and below, the rail becomes an 84 px icon column without widgets. At 900 px and below, the navigation moves into the header.

**Overview.** The hero has three columns: the text, the drawing, and a 200 px column of figures. At 1200 px and below, the figures move under the hero. At 760 px and below, everything stacks.

**Work pages.** Content is centered, up to 1328 px wide with its padding. Cards sit 16 px apart.

- **Neighborhoods** puts the map beside a 360 px inspector, or 320 px at 1200 px and below. The trend and the junction table follow. At 960 px and below, the inspector is above the map.
- **Citywide** puts the map beside its analysis in two equal columns. At 1100 px and below, the map comes first.
- **Serious & fatal** is a two-column grid, with one column at 1100 px and below.

**Targets.** Controls are at least 44 px high. The Overview's photo buttons and the map attribution button are 24 px.

### Rules

**Keep controls still.** Loading data and selecting items must not move controls or the map. Reserve space for changing text, keep selected neighborhoods in one scrolling row, and use `useHeldHeight` for a card that is waiting for data. A finding of a different length can still change a card's height when the data arrives.

**Give every map a keyboard path.** Neighborhood search does the same job as clicking the map. Charts have a table with the same values. The density drawing has a text description.

**Show focus.** Focus is a 2 px ink ring with a 3 px offset. Segmented controls draw it inside the segment.

## Elevation and shapes

- Cards have a 1 px `--rule` border and `--shadow-rest`. In the dark theme they have only the border.
- Only items that float over others use `--shadow-float`: search results, chart tooltips, and items on a map.
- Cards are 24 px round, controls are 22 px so that a 44 px control is a full pill, items inside a card are 10 px, and bars are 2 px.

## Components

### Shared styles

`frontend/src/styles/controls.module.css` holds the page width, cards, buttons, selects, filter pills, and segmented controls. Modules use them through `composes`. The styles are in the `controls` cascade layer, so rules in a page's own module win in any load order.

- **Button:** surface fill and a `--rule-strong` border. Hover darkens the border and fills the button with `--sunk`.
- **Primary button:** ink fill. Only the Overview has one.
- **Segmented control and filter pill:** the selected option has an ink fill. Citywide's selected severity filters also have a check icon.
- **Navigation:** the current page is a surface pill with a border and heavier text.
- **Year slider:** the thumb for a partial end year is dashed.

### Density drawing

- `lib/inkFlow.ts` traces contour lines from the release's KDE grid for the selected years. The Overview, the rail, the Citywide map, and the shift card draw the same field, so they agree.
- Lines get wider and stronger as density rises, all in `--ink`. The highest level is filled, except in the shift card. The lowest line starts at 7% of the peak, so it does not spill onto water.

### Cards

- **Observation card:** a label, a 2rem figure, one sentence, and an arrow. The whole card is a link. The first card is featured, with an ink fill in the light theme and `--accent-soft` in the dark theme.
- **Metric tiles:** `--sunk` tiles in the inspector. On Citywide, the main four are divided by hairlines instead.
- **Table disclosure:** a footer strip across the card on Serious & fatal. An open table scrolls inside its card.
- **States:** loading and error messages are cards with neutral text. Errors have an icon and a **Try again** button, never red.

### Maps

- MapLibre draws OpenFreeMap tiles with token colors. The layers are land, parks, water, minor roads, major roads at 55% opacity, and place names.
- **Neighborhoods:** the ramp fill is at 92% opacity. The selection is a 3.5 px ink line over an 8 px casing.
- **Citywide:** density lines by default, or gray circles for counts. The downtown boundary is a dashed ink line over a casing. The average locations are in a small map in the shift card. In the downtown chart, downtown is a 3 px ink line, and the rest of Seattle is a 2 px `--rule-strong` line.
- **Serious & fatal:** ink dots over a 5 px `--network` line. Major roads use `--rule` here, so the network stands out.
- If WebGL is missing, a note replaces the map and the rest of the page still works.

### Trend chart

- Collisions are an `--ink-3` area at 12% opacity. Burden is a 2 px `--ramp-5` line.
- A partial year is a hollow point that the line does not reach, with a label such as "To Aug 31". Partial months and provisional weeks are hatched. A single partial period is a dashed line.
- A note names the partial period. The table below always matches the chart.

### Junction breakdown
- **Shape:** a full-width card on Neighborhoods, "Where collisions happen", below the trends, so its height never moves content above it. Its subline repeats the inspector scope and years ("Ballard · 2015–2024 · all severity levels"). It holds a real `<table>` with the junction type, a count bar with count and share, and mean severity. The share header names its denominator ("Collisions (share of 1,246)"). Rows keep a fixed registry order so they stay still as the selection and years change; Unknown is last.
- **Color:** count bars are `--ink-3` because they are counts. Mean severity is a `--ramp-5` bar scaled to the largest named category, the same color as burden in the trend chart. Other and Unknown rows have an `--ink-2` label, a hatched `--rule-strong` count bar, and a number without a severity bar.
- **Phones:** below 480 px the count bars drop and the share stacks under the count; the severity bars stay.
- **Low n:** mean severity shows "—" below 30 collisions, so a category with fewer than 30 collisions never gets a bar. This is common for one small neighborhood. No animation on selection or year change.

### Serious & fatal page
- **Shape:** who is hurt and which streets span both columns of the grid at `/severe`. The severe and minor-crash trend comes last. Yearly bars by mode are stacked and share one year axis.
- **Headings state the finding.** A rule writes each heading from the release. A time or street type claim needs 30 collisions. Two streets "stand apart" only when the leader has 20. The first heading gives the fatal share only with 30 or more fatal collisions. A trend percentage compares three-year averages and needs six complete years; with fewer, the heading gives counts. Below a floor, the heading says there is too little data.
- **Deaths:** the opening line gives the fatal count, and the first card compares fatal, severe and all collisions by mode. The map never marks a fatal collision.
- **Color:** grays only. `--ink` is severe collisions, and `--rule-strong` is the comparison (all collisions or street miles). In the street ranking, ink is walking or biking, and `--rule-strong` is motor vehicle only. Fatal is an ink hatch in the first card. In the darkness chart, after dark is ink, dawn or dusk is `--rule-strong`, and daylight is palest, with an edge. The severity ramp never appears. Partial years and unknown values are hollow and dashed, and partial years are labeled with the last day of data ("to Aug 31").
- **Wording:** "recorded" and "concentrate", never risk, danger or cause. The High Injury Network is labelled as context.
- **Mode filter:** it sits between the first card and the four cards it changes, with the selected mode's count beside it, or under it at 1100 px and below.
- **Tables:** per-mile headers name the years they total. The street ranking sorts by severe count or per mile through 44 px header buttons with `aria-sort`. Sorting reorders the same 15 streets. A dash means too few collisions or miles for a per-mile figure.
- **Text:** notes stop at 62ch. Chart labels are 10 to 12 px.

## Motion

Entrances and controls use one ease-out curve, `cubic-bezier(.23, 1, .32, 1)`, without bounce. The photo crossfade uses `ease-in-out`. The durations that several rules share are tokens in `tokens.css`: `--dur-press`, `--dur-route`, `--dur-enter`, `--dur-fade`, and `--dur-crossfade`.

- **Overview entrance, once per page load.** The atmosphere fades in over 1200 ms. Headline lines, lede, actions and readouts rise 10 px (readouts 8 px) over 700 ms at 80, 150, 240, 310 and 380 + 50·i ms. The headline count ticks up from zero over 900 ms (quartic ease-out) while the `<h1>`'s `aria-label` carries the final figure. The ink starts drawing at 120 ms: 900 ms per level, staggered 35 ms, low rings first. Year changes remount the page without any of this; only the ink redraws, because its shape changes with the years.
- **Observation cards.** The cards reveal once, when 15% of the row is visible. Each rises 12 px and fades in over 600 ms, 70 ms after the one before. After the first entrance they appear without the reveal.
- **Route entry.** In-app navigation to any route rises 6 px over 220 ms. A hard load gets no route entry.
- **Controls.** Buttons press to 98% on `:active` (100 ms). Links do not. Hover changes take 150 ms on the Overview's buttons and cards, and are instant elsewhere. Disclosure chevrons rotate 90° in 150 ms. Picker results enter from 4 px above over 160 ms. The map flies to a selection.
- **Atmosphere photos.** Each photo holds for 5 s, then the next eases in over 1200 ms on top of it; the outgoing photo stays at full opacity until it is covered, so paper never shows through mid-change. The app fetches and decodes the next photo halfway through the hold, and the switch waits for it. Auto-advance stops while the tab is hidden and when the viewer pauses it; the pause/play button and six dots sit at the bottom right of the ink figure.
- **Reduced motion.** The atmosphere photos start paused (play still works, with 150 ms fades). Every entrance becomes an opacity fade of 150 ms or less with no movement; the count shows its final value; the ink appears finished; press transforms, map flights and the loader spin stop.
- **Serious & fatal bars.** When the mode changes, the street type bars scale and their value labels slide over 220 ms, so a reader sees which bars moved. The High Injury Network fades over 150 ms. Year changes, lines, the time grid, the street ranking and every table change at once. Reduced motion makes both effects instant.
- **Charts.** Apart from the street type bars, chart marks do not animate (`isAnimationActive` is off). Only the tooltip slides between points.
- **Planned, not shipped.** Year playback (a control that steps the whole page year by year) and chart transitions between grains and ranges.
- **Always.** Animate transform, opacity and stroke offset only (color on hover). The row of selected neighborhoods is the exception: its cut edge fades until the reader scrolls to the end. Nothing loops except the loading spinner and the atmosphere photos, which have a pause control. No parallax or scroll-jacking; the only movement that scrolling starts is the Overview's one-shot card reveal.

### Overview photographs

Six blurred Seattle traffic photographs rotate behind the hero, with an 8-level copy of the density field at 22% opacity. They are `aria-hidden` and have no tint. In the light theme they are inverted and multiplied at 40% opacity, so light trails read as faint ink. In the dark theme they are screened at 50%.

A mask keeps most of the text clear of the photographs. Across all six photographs, both themes, and nine widths from 320 to 1920 px, body text has at least 6.2:1 contrast, and the photo buttons have at least 3.1:1. Measure again after a change to the photographs, their opacity, or the mask.

Each file is a 960 × 540 grayscale WebP in `frontend/src/assets/atmosphere/`. All six total about 130 KB, and only the first loads with the page. They are matched in tone to the first, so none dominates. Match a new one the same way. Photos, all Unsplash License: I-5 at blue hour, Chad Peltola (unsplash.com/photos/_AwXMMw-qOI); I-5 express lanes, Josh Hild (jnKmU80sa0I); I-5 below the skyline, Casey Horner (UNUZ5JdrDBw); downtown at night, Jesse Collins (CKD2uFQOPWc); Fourth Avenue from above, Josh Hild (jXCU5vkbTCI); rainy crosswalk, Josh Hild (sDQHl4AeDzM). The other pages have no photographs.

## Do and don't

- **Do** compute every density drawing from the release's KDE for the selected years.
- **Do** mark partial years with a hollow or dashed mark and a note, everywhere they appear.
- **Do** generate observations and findings by rule from the pinned release. Phrase them as observations, never as causes.
- **Do** keep tables, keyboard paths, and reduced motion working for every new interaction.
- **Don't** add another color, a gradient fill, glass, or a second font.
- **Don't** draw density as a heat blob.
- **Don't** put a small label or kicker above a heading.
- **Don't** add motion that loops without a pause control, parallax, or scroll-jacking.
- **Don't** show model predictions, risk rates, or causal claims.
