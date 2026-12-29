# Production Chains

An interactive reference for the production chains of [Against the Storm](https://store.steampowered.com/app/1336490/Against_the_Storm/).

**Open it: https://againstthestorm.blueredyellow.win/**

- **Goods:** pick a good in the list to see its chain: its own recipe in the middle, outlined, with its ingredients on the left and its uses on the right. Ingredients close together are alternatives, and a `+` separates them from the alternatives for the next ingredient. Craft lists the buildings that make the good, and the lines of the ingredients lead there; point at a building to see its amounts beside the ingredients, and click it to keep them. Gather lists the places, the best first, with the chance of getting the good if it is not sure, and below them the buildings that harvest them and how long that takes. Every good has its own color, and so does the line that leads to it. Point at a good to light its route to the centre, each line in the color of the good it carries.
- **Expanding:** what is beside the recipe is one line for each good: how much of it is needed, its name, and small icons of its ingredients on the left side or of its uses on the right side. Point at the line to see what is in it. Click it to open it: its card with the buildings or places, and its own ingredients or uses behind it. The round button beside it shows only what is behind it, and keeps that open when you close the card. While that is hidden, the torn-off ends of its lines show that there is more. A node remembers what was open behind it. `Expand All` opens every good once, as near the centre as possible, and `Collapse All` closes everything and shows all that is left.
- **Buildings and species** open the same way.
- **Shortcuts:** `/` jumps to the search and selects its text, a search with one match left opens it, the arrow keys walk through the list, `Esc` returns to Leather, the page that opens first, drag and scroll to move around, `Fit view` shows the whole tree. Every page has its own link, and your browser remembers what you expanded on it and where you were, so going back shows it as you left it.

Data is from game version 1.11.5R (2026-12-29).

## Run it locally

There is no build step and nothing to install. You need Node 22 or later:

```
npm start     # http://127.0.0.1:8123
npm test
```

## Publish

Cloudflare serves the site as static files (`wrangler.jsonc`; `.assetsignore` lists what is public). Every push to `main` is tested and published automatically; `npm run deploy` publishes by hand. The old github.io address only redirects here (`CNAME`).

## Update after a game patch

`tools/extract.py` reads your own copy of the game (it never changes it) and rewrites `data/game.json` and the images in `assets/`. `npm run colors` then gives every good its line color. With [uv](https://docs.astral.sh/uv/):

```
uv run --with UnityPy==1.25.4 --with TypeTreeGeneratorAPI==0.0.10 tools/extract.py "C:/Program Files (x86)/Steam/steamapps/common/Against the Storm"
npm run colors
npm test
```

## Credits

This is an unofficial fan project. It is not affiliated with or endorsed by Eremite Games or Hooded Horse. Against the Storm, its artwork and its game data belong to Eremite Games.

Fonts: [Spectral](https://github.com/productiontype/Spectral) and [Roboto Condensed](https://github.com/googlefonts/roboto-3-classic), both under the SIL Open Font License (see `assets/fonts`).
