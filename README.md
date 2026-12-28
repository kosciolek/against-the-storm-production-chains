# Production Chains

An interactive reference for the production chains of [Against the Storm](https://store.steampowered.com/app/1336490/Against_the_Storm/).

**Open it: https://againstthestorm.blueredyellow.win/**

- **Map:** every good, from raw to finished, in three groups: gathered, made in one step, and made in two. A good stands where its shortest route puts it; its popup gives the range when other ingredients take longer. A book marks goods you can both gather and make. Point at one to trace what goes into it and what is made from it. Every good has its own color, and a line has the color of the good it carries.
- **Goods:** click a good to see its whole chain: ingredients on the left, uses on the right. Goods in one box are alternatives; you need one from every box joined by `+`. The list above a box names the buildings that make the good; click one to see its amounts. Arrows fold and unfold a branch.
- **Buildings and species** open the same way.
- **Shortcuts:** `/` searches, `Esc` or "View all" returns to the map, drag and scroll to move around. Every view has its own link.

Data is from game version 1.11.5R.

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
