# Production chain explorer: design

An interactive reference for Against the Storm production chains, hosted on GitHub Pages.
It is a pure explorer: no run tracking, no ratio calculator.

## What the data allows

Extracted from game version 1.11.5R:

- Every good has exactly **one** ingredient pattern. Buildings differ only in amounts, time and stars.
- A pattern is one to three **slots**. Each slot accepts any one of its listed goods.
- The graph has no cycles.

So a chain is an AND/OR tree: one good from *every* slot, *any* good within a slot.

## Views

| View | Route | Shows |
|---|---|---|
| Map | `#/` | Every good, in columns from raw to finished. Hover traces the full chain both ways. |
| Good | `#/good/<id>` | Ingredients to the left, uses to the right. Rows expand on demand. |
| Building | `#/building/<id>` | Everything the building makes, each with its ingredients. |
| Species | `#/species/<id>` | The goods a species wants, each with its ingredients. |

The focus view is a **tree with grouped slots**, not a merged graph. A merged graph of a late good
(Pack of Luxury Goods has 39 goods behind it) crosses itself into noise. In the tree, a slot is one
box, its rows are the alternatives, and `+` joins the slots, as in the game's own recipe panel.

## Look

The game's own 9-slice UI sprites, used through CSS `border-image`. Fonts are open-licence stand-ins:
Spectral for the game's Iowan Old BT (commercial, so not shipped), and Roboto Condensed.

## Structure

No build step and no runtime dependencies. GitHub Pages serves the repository as it is.

- `tools/extract.py` reads a local game install and writes `data/game.json` and `assets/`.
- `js/model.js`, `js/layout.js`: pure functions, covered by `tests/`.
- `js/graph.js`, `js/codex.js`, `js/details.js`, `js/viewport.js`: DOM.
- `js/main.js`: loads the data, routes, wires the parts.

## Failure handling

- Unknown route or id: fall back to the map.
- Data fails to load: a visible message, not a blank page.
- `prefers-reduced-motion`: no rain, no animated transitions.
