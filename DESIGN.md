# DESIGN.md — Option B · "Monochrome Geist"
*Inspired by Vercel's dashboard language (Geist type, black-on-white, shadow-as-border). Original token set for this project; Geist fonts are open-source (SIL OFL). No logos or brand marks.*

## 1. Visual theme
Crisp, light, engineering-grade. Pure white cards on an off-white canvas, 1px "shadow borders", black
primary, tight Geist typography and Geist Mono numerals. Status color appears only in small pills and
alerts, so the page reads like a well-typeset report — ideal for README screenshots and the reviewer walkthrough.

Best for: assessment reviewers, screenshots/PDFs, clarity. Risk: can feel plain; relies on typography.

## 2. Color tokens
```css
@import "tailwindcss";
:root {
  --background: #fafafa;
  --card: #ffffff;
  --card-2: #fafafa;
  --foreground: #171717;
  --muted-foreground: #666666;
  --subtle-foreground: #8f8f8f;
  --border: #ebebeb;
  --border-strong: #d4d4d4;
  --primary: #171717;          /* black — selected tab, focus ring */
  --primary-foreground: #ffffff;
  --link: #0068d6;
  --ring: #171717;
  --radius: 6px;
  --shadow-border: 0 0 0 1px rgba(0,0,0,0.08);
  --shadow-card: 0 0 0 1px rgba(0,0,0,0.08), 0 2px 2px rgba(0,0,0,0.04);

  --status-live: #107d32;
  --status-warn: #a35200;
  --status-stopping: #c2410c;
  --status-off: #666666;
  --status-demo: #7d3dd6;
  --status-danger: #cb2a2f;
  --status-info: #0068d6;
}
@theme inline {
  --color-background: var(--background); --color-foreground: var(--foreground);
  --color-card: var(--card); --color-muted-foreground: var(--muted-foreground);
  --color-border: var(--border); --color-primary: var(--primary); --color-ring: var(--ring);
  --font-sans: "Geist", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
}
```
Fonts: `pnpm add geist` (npm package ships the font files) or `@fontsource/geist-sans` + `@fontsource/geist-mono` — local, no CDN at runtime.
Status pill: `background: color-mix(in srgb, var(--status-x) 9%, white); color: var(--status-x);` no border.

## 3. Typography
| Role | Size / line | Weight | Tracking | Font |
|---|---|---|---|---|
| Page title | 24/32 | 600 | -0.03em | Geist |
| Section label | 14/20 | 500 | -0.01em | Geist, foreground |
| KPI value | 32/36 | 600 | -0.04em | Geist Mono, tabular |
| KPI caption | 13/18 | 400 | 0 | Geist, muted |
| Body / cell | 14/20 | 400 | 0 | Geist; numbers Geist Mono |
| Reason code | 12/16 | 500 | 0 | Geist Mono |

## 4. Components
- **Card**: `bg-card rounded-[8px]` + `box-shadow: var(--shadow-card)` (no CSS border). Padding 20px.
- **Badge (mode)**: pill, 24px, Geist Mono 12px uppercase, status pill style, 6px dot.
- **"SIMULATED" tag**: black pill, white text — unmissable.
- **Alert**: white card, 1px status border, icon in status color, title 14/600.
- **Progress**: 6px track `#ebebeb`, fill `#171717`; warn/danger colors at thresholds.
- **Table**: no zebra; 1px row dividers `--border`; header 12px muted; rows 40px; numbers right, mono.
- **Tabs**: segmented control — `bg-card-2` track, active segment white with `--shadow-border`.
- **Buttons**: none (read-only). Table controls = ghost inputs with `--shadow-border`.

## 5. Layout
Max width 1200px; 32px page padding (16px mobile); grid gap 16px; same grid as spec §10.

## 6. Depth
Two levels only: canvas (#fafafa) and card (white + shadow-border). Popovers: `0 4px 16px rgba(0,0,0,.08), var(--shadow-border)`.

## 7. Motion
150ms ease on hover background (`#f2f2f2`). Nothing else.

## 8. Do / Don't
- ✅ Black/white first; color only for status. ✅ Generous whitespace, strong type hierarchy.
- ❌ No colored card backgrounds. ❌ No more than one accent (black) — blue only for links.

## 9. Agent prompt
"Build the status panel per DESIGN.md Option B: off-white canvas, white cards with 1px shadow-borders,
Geist + Geist Mono, black primary, tiny colored status pills, segmented tabs. shadcn components themed via these tokens."
