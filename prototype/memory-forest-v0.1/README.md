# Forest interface prototype

This directory contains the browser-side forest experience used by the Next.js application.

## How it is used

The main app embeds the forest at `/forest-preview/index.html`. Before development and production builds, `scripts/prepare-forest-preview.mjs` copies this directory's `src/` assets into `public/forest-preview/` and prepares the HTML entry point.

To inspect the standalone interface directly, start a static server from this directory:

```sh
python3 -m http.server 5173 --bind 127.0.0.1
```

Then open http://127.0.0.1:5173/.

The standalone page is useful for visual inspection. The integrated Next.js routes are the supported demo entry points for the full application flow.

## Contents

- `index.html` — forest interface markup and prototype shell.
- `src/components/public-forest.html` — readable copy of the forest component structure.
- `src/styles/forest.css` — forest, story, writing, photo and drawing styles.
- `src/scripts/` — forest rendering, local storage, writing, AI companion, resonance, image and drawing interactions.
- `src/art/` — original SVG woodland and linden-leaf illustrations.
- `tests/` — focused browser test pages for the prototype.

## Browser storage and privacy

The prototype stores private memories and drafts in the current browser. This data is not a cloud account and does not automatically sync across devices or browsers. The public forest uses fictional curated stories.

AI requests are sent only after the user invites the companion or separately consents to resonance. Photos and drawings remain local to the browser and are not sent to the AI endpoint. See the root [README](../../README.md) and [architecture notes](../../ARCHITECTURE.md) for the complete demo boundaries.
