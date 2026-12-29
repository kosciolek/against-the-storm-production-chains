import { buildModel } from './model.js';
import { buildTree, layoutTree, nextLevel, SIZE } from './layout.js';
import { createViewport } from './viewport.js';
import { createGraph } from './graph.js';
import { createCodex } from './codex.js';
import { createDetails } from './details.js';
import { createMemory } from './memory.js';
import { createTooltip } from './tooltip.js';

const REPOSITORY = 'https://github.com/kosciolek/against-the-storm-production-chains';
const GITHUB = 'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z'; // its mark
const $ = (selector) => document.querySelector(selector);
const narrow = matchMedia('(max-width: 860px)');
const drawer = matchMedia('(max-width: 1080px)'); // the list slides in over the tree

const MAIN_PAGE = '#/good/leather';

async function start() {
  const response = await fetch('data/game.json');
  if (!response.ok) throw new Error(`data/game.json: ${response.status}`);
  const model = buildModel(await response.json());
  const stage = $('#stage');
  const world = $('#world');
  const details = $('#details');
  const known = { good: model.goods, building: model.buildings, species: model.species };
  const state = { focus: null, open: new Set(), detailsOpen: !narrow.matches, layout: null, next: [], whole: false }; // open: the expanded nodes, next: what Expand One opens, whole: whether all of the tree was asked for
  let byKey = false; // whether a link was followed with the keyboard, so that the focus has to move to the new page
  let tabbed = false; // whether the last thing pressed was Tab

  const memory = createMemory(() => localStorage);

  const viewport = createViewport(stage, world, () => {
    const pad = narrow.matches ? 14 : 44;
    const open = !details.hidden;
    const codex = drawer.matches ? 0 : $('#codex').offsetWidth;
    return {
      top: (drawer.matches ? 52 : 0) + pad, left: codex + pad,
      right: pad + (open && !narrow.matches ? details.offsetWidth : 0),
      bottom: pad + (narrow.matches ? 52 + (open ? details.offsetHeight : 0) : 36), // the buttons at the bottom
    };
  });
  const graph = createGraph({ model, nodes: $('#nodes'), edges: $('#edges'), viewport });
  const codex = createCodex({ model, tabs: $('#tabs'), list: $('#list'), input: $('#search input') });
  const panel = createDetails({ model, body: $('#details-body') });
  const tooltip = createTooltip({ model, el: $('#tooltip'), viewport, preview: graph.preview });

  /** Draws the tree. The node `hold` stays where it is on the screen, and everything else moves around it. Returns how long that takes. */
  function draw(how) {
    const tree = buildTree(model, state.focus, { open: state.open });
    state.next = nextLevel(tree);
    $('#expand-one').setAttribute('aria-disabled', !state.next.length);
    state.layout = layoutTree(tree);
    const { held, ms } = graph.showTree(state.layout, how);
    if (held) viewport.hold(held, ms);
    return ms;
  }
  /** Centres on what was opened, with its neighbours beside it if they fit. `whole` shows the entire tree instead. */
  function fit({ glide = true, whole = false } = {}) {
    state.whole = whole;
    if (whole) { viewport.fit(state.layout.bounds, { glide }); return; }
    const { x, y, w, h } = state.layout.center;
    const parts = [...state.layout.boxes, ...state.layout.arrows];
    if (state.focus.kind === 'good') { // the recipe, with what is next to it if there is room
      const [{ up, down }] = state.layout.center.rows;
      const next = new Set([...down ?? [], ...up.flatMap((s) => s.slots).flat().flatMap((row) => row.up)]);
      const beside = parts.filter((b) => next.has(b.stack));
      const own = { x, y, w, h };
      const around = (boxes) => { // the recipe and what is beside it
        const [left, up, right, down] = [Math.min(x, ...boxes.map((b) => b.x)), Math.min(y, ...boxes.map((b) => b.y)), Math.max(x + w, ...boxes.map((b) => b.x + b.w)), Math.max(y + h, ...boxes.map((b) => b.y + b.h))];
        return { x: left, y: up, w: right - left, h: down - up };
      };
      const all = around(beside);
      const across = Math.max(-all.x, all.x + all.w);
      const reach = Math.max(y + h / 2 - all.y, all.y + all.h - y - h / 2);
      const { x: from, w: width } = around(beside.filter((b) => b.side === (up.some((s) => s.type === 'ingredients') ? 'up' : 'down')));
      const least = Math.min(0.42, viewport.scaleFor(own) - 0.001); // if the recipe is that small anyway, what is beside it costs nothing
      const views = narrow.matches ? [] : [
        { least: 0.6, x: -across, y: y + h / 2 - reach, w: 2 * across, h: 2 * reach }, // with the recipe in the middle
        { least: 0.6, ...all }, // smaller names are hard to read
        { ...own, least: 0.6, x: -across, w: 2 * across },
        { ...own, least: 0.6, x: all.x, w: all.w },
        { ...own, least, x: from, w: width }, // only the ingredients, or only the uses if there are none
      ];
      viewport.fit(views.find((v) => viewport.scaleFor(v) >= v.least) ?? own, { glide });
      return;
    }
    const zoom = narrow.matches ? { floor: 0.55, least: 0.55, column: 0.55 } : { floor: 0.75, least: 0.57, column: 0.66 };
    const stacks = new Set(state.layout.center.rows.flatMap((row) => [...(row.up ?? []), ...(row.down ?? [])]));
    const first = parts.filter((b) => stacks.has(b.stack));
    const spare = 20; // backdrops may reach into the margin of the view
    const beside = Math.max(SIZE.boxWidth.up + SIZE.gap, ...first.flatMap((b) => [x - b.x, b.x + b.w - x - w])) - spare;
    const wide = { x: x - beside, y, w: w + 2 * beside, h };
    const left = { ...wide, w: w + beside };
    if (!narrow.matches && viewport.scaleFor(wide) < zoom.least && viewport.scaleFor(left) >= 0.5) { // no room for both sides
      viewport.fit(left, { ceiling: zoom.floor, glide });
      return;
    }
    const reach = Math.max(h / 2, ...first.flatMap((b) => [-b.y, b.y + b.h]));
    const tall = { ...wide, y: -reach, h: 2 * reach }; // the neighbours from top to bottom, if there is room
    viewport.fit(viewport.scaleFor(tall) >= zoom.column ? tall : wide, { ...zoom, glide });
  }

  function showDetails() {
    details.hidden = !state.detailsOpen;
    $('#open-details').hidden = state.detailsOpen;
    document.body.classList.toggle('has-details', !details.hidden);
  }

  function showCodex(open) {
    document.body.classList.toggle('codex-open', open);
    $('#open-codex').setAttribute('aria-expanded', open);
  }

  /** Keeps the page as it is now, for the next visit. */
  function remember() {
    if (state.focus) memory.save(state.focus, { open: state.open, at: viewport.touched || state.whole ? viewport.place : null });
  }

  function route() {
    const [, kind, id] = /^#\/(good|building|species)\/([^/]+)$/.exec(location.hash) ?? [];
    if (!known[kind]?.has(id)) { // no address, or an unknown one
      history.replaceState(null, '', MAIN_PAGE);
      route();
      return;
    }
    remember(); // the page that is left, before anything changes
    const focus = { kind, id };
    const last = memory.load(focus);
    state.focus = focus;
    state.open = last.open;
    document.body.classList.add('focused');
    showDetails();
    codex.show(focus);
    tooltip.hide();
    panel.show(focus);
    draw({ fresh: true });
    graph.trace(null);
    if (last.at) viewport.put(last.at);
    if (!last.at || !viewport.sees(state.layout.bounds)) fit({ glide: false });
    if (byKey) $('.main, .center-list').focus({ preventScroll: true });
    byKey = false;
    document.title = `ATStorm - ${known[kind].get(id).name}`;
  }

  /**
   * Opens what the buttons `folds` stand for or, if the first of them is open, closes it. A header opens the card of its node (`|card`)
   * together with what is behind the node, and closes both, but what was opened with the arrow (`|kept`) is only closed with the arrow.
   * What is open further behind is remembered. The node `hold` stays in place.
   */
  function toggle(folds, hold = folds[0].split('|')[0]) {
    const open = !state.open.has(folds[0]);
    for (const fold of folds) {
      const [node, card] = fold.split('|');
      const kept = `${node}|kept`;
      if (open) state.open.add(node).add(card ? fold : kept);
      else {
        state.open.delete(fold);
        if (!card || !state.open.has(kept)) state.open.delete(node);
        if (!card) state.open.delete(kept);
      }
    }
    draw({ hold, brisk: !folds[0].endsWith('|card') }); // one-line nodes are easier to follow than cards
    remember();
  }
  /** Closes every node, forgets what was open and shows all that is left. */
  function collapseAll() {
    state.open = new Set();
    const ms = draw();
    fit({ whole: true, glide: ms }); // together with the tree
    remember();
  }
  /** Opens the next level of the tree, or the rest of a level that is partly open. Shows the whole tree as long as it is readable. */
  function expandOne() {
    for (const key of state.next) state.open.add(key);
    const ms = draw({ hold: 'center' });
    if (viewport.scaleFor(state.layout.bounds) >= 0.6) fit({ whole: true, glide: ms });
    remember();
  }
  $('#collapse-all').addEventListener('click', collapseAll);
  $('#expand-one').addEventListener('click', expandOne);
  $('#fit-view').addEventListener('click', () => fit({ whole: true }));

  $('#nodes').addEventListener('click', (e) => {
    const header = e.target.closest('[data-fold]');
    const root = e.target.closest('[data-root] > button')?.parentElement.dataset.root; // a good in the list of a building or species: both its sides
    if (header) toggle([header.dataset.fold]);
    else if (root) toggle([`up:${root}`, `down:${root}`].map((k) => $(`.fold:is([data-fold="${k}"], [data-fold="${k}|card"])`)?.dataset.fold).filter(Boolean), 'center');
    if (header || root) tooltip.hush(e);
    else if (!e.detail) tooltip.hide(); // from the keyboard: the popup of the focused row would cover what moves there
  });
  stage.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && !viewport.dragging) graph.trace(e.target); });
  stage.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') graph.trace(null); });
  stage.addEventListener('focusin', (e) => {
    graph.trace(e.target);
    if (!tabbed) return;
    viewport.reveal(viewport.spot(e.target.closest('.arrow, .row, .maker') ?? e.target));
  });
  stage.addEventListener('focusout', (e) => { if (!stage.contains(e.relatedTarget)) graph.trace(null); });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && !e.detail && !e.ctrlKey && !e.metaKey && !e.shiftKey && a.hash !== location.hash && (drawer.matches || !a.closest('#codex'))) byKey = true;
  });
  const setDetails = (open) => { state.detailsOpen = open; showDetails(); if (!viewport.touched) fit(); $(open ? '#close-details' : '#open-details').focus({ preventScroll: true }); };
  $('#close-details').addEventListener('click', () => setDetails(false));
  $('#open-details').addEventListener('click', () => setDetails(true));
  $('#open-codex').addEventListener('click', () => showCodex(!document.body.classList.contains('codex-open')));
  stage.addEventListener('pointerdown', () => showCodex(false));
  $('#codex').addEventListener('click', (e) => {
    if (!e.target.closest('a')) return;
    showCodex(false);
    if (drawer.matches) $('#search input').blur(); // the list is a drawer: close the keyboard with it
  });
  document.addEventListener('pointerdown', () => { tabbed = false; }, { capture: true, passive: true });
  document.addEventListener('keydown', (e) => {
    tabbed = e.key === 'Tab';
    if (e.key === '/') { e.preventDefault(); showCodex(true); $('#search input').focus(); $('#search input').select(); }
    if (e.target.matches('input') || e.key !== 'Escape') return;
    if (drawer.matches && document.body.classList.contains('codex-open')) {
      showCodex(false);
      $('#open-codex').focus();
    } else location.hash = MAIN_PAGE;
  });
  addEventListener('hashchange', route);
  addEventListener('pagehide', remember);
  document.addEventListener('visibilitychange', () => { if (document.hidden) remember(); }); // phones may close a page without another word
  let resizing;
  addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (!viewport.touched || !viewport.sees(state.layout.bounds)) fit(); }, 120); });

  $('#credit').innerHTML = `Unofficial fan project. Art and data © Eremite Games. ${model.data.version ? `Game version ${model.data.version} (${model.data.date}). ` : ''}<a href="${REPOSITORY}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="${GITHUB}"/></svg>Source</a>`;
  route();
}

start().catch((error) => {
  console.error(error);
  const el = $('#fatal');
  el.textContent = 'The game data could not be loaded. Reload the page to try again.';
  el.hidden = false;
});
