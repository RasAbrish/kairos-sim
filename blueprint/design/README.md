# Design options: pick one before implementation

Open `preview/index.html` in any browser. Use the bar at the top to switch between the **3 options** and the
**3 states** (representative, risk halted, after restart). All three render the same `sample-snapshot.json`,
which matches the UI contract in `contracts/types.ts` §7.

| Option | Inspired by (getdesign.md family) | Feel | Best for |
|---|---|---|---|
| **A · Midnight Precision** | Linear | dark operator console, hairlines, mono numerals, indigo accent | long monitoring sessions |
| **B · Monochrome Geist** ⭐ | Vercel | light, typographic, black/white, 1px shadow borders | reviewers, README screenshots, walkthrough |
| **C · Financial Trust** | Coinbase | soft rounded tiles, big money numerals, confident blue | stakeholder demos |

⭐ Recommendation: **B**. The assessment is judged by engineers reading code and screenshots, and B is the
clearest in a light PDF/README with the least styling code. The panel is worth only 5 points.

These DESIGN.md files are **original token sets written for this project** in the style of each company's
public product UI. They contain no logos or brand assets. If you'd rather start from the community file,
download it from `https://getdesign.md/<brand>/design-md` and keep the status-color section from ours.

## How to lock the choice
1. Edit `CHOSEN.md` → put `A`, `B` or `C` on the first line.
2. Claude Code (Phase P7) copies `design/options/<choice>/DESIGN.md` to the repo root as `DESIGN.md` and
   pastes its token block into `apps/panel/src/index.css`.
