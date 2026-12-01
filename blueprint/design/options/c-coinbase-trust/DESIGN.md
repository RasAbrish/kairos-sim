# DESIGN.md — Option C · "Financial Trust"
*Inspired by Coinbase's fintech UI (confident blue, big numerals, soft rounded surfaces). Original token set for this project; Coinbase's proprietary fonts are replaced with Inter. No logos or brand marks.*

## 1. Visual theme
A consumer-grade financial dashboard: white canvas, soft gray surfaces, generous radius, one confident
blue, and large friendly numerals for money. Positive/negative semantics are strong (green/red), which suits
cash, exposure and loss. Reads as "money is safe here".

Best for: stakeholder demos, non-engineer readers. Risk: more whitespace → audit table needs scrolling; must
avoid looking like a trading app with buttons (it's read-only).

## 2. Color tokens
```css
@import "tailwindcss";
:root {
  --background: #ffffff;
  --card: #ffffff;
  --card-2: #f5f7fa;            /* soft surface for KPI tiles / table header */
  --foreground: #0a0b0d;
  --muted-foreground: #5b616e;
  --subtle-foreground: #89909e;
  --border: #e3e6eb;
  --border-strong: #cfd4dc;
  --primary: #0052ff;           /* brand-like blue: focus, progress, selected tab */
  --primary-foreground: #ffffff;
  --ring: #0052ff;
  --radius: 16px;

  --status-live: #098551;
  --status-warn: #b26b00;
  --status-stopping: #d4500f;
  --status-off: #5b616e;
  --status-demo: #6f3ff5;
  --status-danger: #cf202f;
  --status-info: #0052ff;
}
@theme inline {
  --color-background: var(--background); --color-foreground: var(--foreground);
  --color-card: var(--card); --color-muted-foreground: var(--muted-foreground);
  --color-border: var(--border); --color-primary: var(--primary); --color-ring: var(--ring);
  --font-sans: "Inter Variable", Inter, ui-sans-serif, system-ui, sans-serif;
  --font-mono: "Roboto Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
}
```
Fonts local via `@fontsource-variable/inter`, `@fontsource/roboto-mono`.
Status pill: `background: color-mix(in srgb, var(--status-x) 10%, white); color: var(--status-x); border-radius: 999px;`

## 3. Typography
| Role | Size / line | Weight | Tracking | Font |
|---|---|---|---|---|
| Page title | 28/36 | 600 | -0.02em | Inter |
| Card title | 16/24 | 600 | -0.01em | Inter |
| KPI value (money) | 36/40 | 600 | -0.03em | Inter, tabular-nums |
| KPI caption | 14/20 | 400 | 0 | Inter muted |
| Body / cell | 14/20 | 400 | 0 | Inter, tabular-nums |
| Reason code | 12/16 | 500 | 0 | Roboto Mono |

## 4. Components
- **Card**: `rounded-[16px] border border-border bg-card p-6`; KPI tiles use `bg-card-2` with no border.
- **Badge (mode)**: pill 28px, 13px/600, status pill style, leading dot.
- **"SIMULATED" tag**: blue outline pill.
- **Alert**: rounded 12px, tinted status background (8%), icon + title + body.
- **Progress**: 8px rounded track `#eef0f3`, fill `--primary`; warn/danger at thresholds.
- **Table**: header `bg-card-2` rounded top; rows 52px; ticker cell with 28px circular monogram avatar (gray, initials only).
- **Tabs**: pill tabs; active = `--primary` 10% tint + blue text.

## 5. Layout
Max width 1200px; 32px padding (16px mobile); gap 20px; KPI tiles 2×2 on tablet, 4 across on desktop.

## 6. Depth
Soft: cards flat with border; popovers `0 8px 28px rgba(10,11,13,.12)`.

## 7. Motion
200ms ease-out on hover tints. No number tickers.

## 8. Do / Don't
- ✅ Money big and legible; green only for "ok/positive", red only for halt/loss/unknown.
- ❌ No CTA-style blue buttons (nothing is actionable). ❌ No crypto/brand imagery.

## 9. Agent prompt
"Build the status panel per DESIGN.md Option C: white canvas, soft gray KPI tiles, 16px radius cards,
Inter with large tabular money numerals, single blue primary, rounded status pills, pill tabs."
