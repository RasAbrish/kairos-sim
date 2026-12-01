# DESIGN.md — Option A · "Midnight Precision"
*Inspired by Linear's product UI (dark, dense, quiet). Original token set written for this project — not a copy of Linear's assets. No logos or brand marks.*

## 1. Visual theme
A near-black operator console. Calm, low-contrast chrome so that **status color is the loudest thing on
screen**. Dense but breathable; numbers in monospace; hairline borders instead of shadows. Feels like a
tool engineers leave open all day.

Best for: ops/risk monitoring, long sessions, reviewers who live in dark IDEs.
Risk: dark UIs screenshot less clearly in a PDF/README; amber/red must keep 4.5:1 contrast.

## 2. Color tokens (paste into `apps/panel/src/index.css`)
```css
@import "tailwindcss";
:root {
  --background: #08090a;        /* app canvas */
  --card: #0f1011;              /* panels */
  --card-2: #141516;            /* raised rows, table header */
  --popover: #141516;
  --foreground: #f7f8f8;        /* primary text */
  --muted-foreground: #8a8f98;  /* secondary text */
  --subtle-foreground: #62666d; /* tertiary, captions */
  --border: rgba(255,255,255,0.08);
  --border-strong: rgba(255,255,255,0.14);
  --primary: #7170ff;           /* indigo accent — focus, links, selected tab */
  --primary-foreground: #ffffff;
  --ring: #7170ff;
  --radius: 8px;

  --status-live: #4cb782;       /* LIVE / ok */
  --status-warn: #f2994a;       /* EXIT_ONLY / retry wait */
  --status-stopping: #f76b15;
  --status-off: #8a8f98;
  --status-demo: #b59aff;
  --status-danger: #eb5757;     /* HALTED / UNKNOWN / LATCHED */
  --status-info: #5e9eff;       /* SELL_PENDING */
}
@theme inline {
  --color-background: var(--background); --color-foreground: var(--foreground);
  --color-card: var(--card); --color-muted-foreground: var(--muted-foreground);
  --color-border: var(--border); --color-primary: var(--primary); --color-ring: var(--ring);
  --font-sans: "Inter Variable", Inter, ui-sans-serif, system-ui, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
}
```
Status tint pattern: `background: color-mix(in srgb, var(--status-x) 14%, transparent); color: var(--status-x); border: 1px solid color-mix(in srgb, var(--status-x) 30%, transparent);`

## 3. Typography
| Role | Size / line | Weight | Tracking | Font |
|---|---|---|---|---|
| Page title | 20/28 | 600 | -0.015em | sans |
| Card title (uppercase label) | 11/16 | 500 | 0.06em | sans, `--muted-foreground` |
| KPI value | 28/32 | 600 | -0.02em | **mono**, tabular-nums |
| Body | 13/20 | 400 | -0.005em | sans |
| Table cell | 13/20 | 400 | 0 | numbers mono |
| Code / reason code | 12/16 | 500 | 0 | mono |

## 4. Components (shadcn/ui mapping)
- **Card**: `bg-card border border-border rounded-[10px] p-4`, no shadow. Header = uppercase label + optional right-aligned meta.
- **Badge (mode)**: 22px tall, radius 6px, status tint pattern, dot `●` before text, mono uppercase 11px.
- **"SIMULATED" tag**: always visible, dashed border `--border-strong`, muted text.
- **Alert (halt)**: left 2px bar in `--status-danger`, tinted bg, title 13/600.
- **Progress**: 4px track `rgba(255,255,255,.06)`, fill `--primary`; switches to warn ≥ 80%, danger ≥ 100%.
- **Table**: header `bg-card-2` 11px uppercase muted; rows 36px; hover `rgba(255,255,255,.03)`; numbers right-aligned mono.
- **Tabs**: underline style, active = foreground text + 2px `--primary` underline.
- **Reason code chip**: mono 12px, `bg-card-2`, 1px border.

## 5. Layout
- Max width 1280px, padding 24px (16px mobile). 12-col grid, gap 12px.
- KPI row 4 × 3 cols; Reasons 7 cols + Exposure 5 cols; tables full width.
- Spacing scale 4/8/12/16/24/32.

## 6. Depth
Flat. Elevation = slightly lighter surface (`card` → `card-2`) + border. No drop shadows except popovers: `0 8px 24px rgba(0,0,0,.5)`.

## 7. Motion
120ms ease-out on hover/tab underline only. No animated numbers (snapshot is static).

## 8. Do / Don't
- ✅ Let status colors carry meaning; keep everything else grayscale + one indigo accent.
- ✅ Monospace + tabular numbers for every amount, qty, time.
- ❌ No gradients, glows, or glassmorphism. ❌ No green/red for non-status decoration.

## 9. Agent prompt
"Build the read-only status panel following DESIGN.md Option A: near-black canvas, hairline borders,
uppercase micro-labels, monospace tabular numerals, one indigo accent, status tints for modes/exit states.
Use shadcn Card/Badge/Alert/Progress/Table/Tabs with the tokens above."
