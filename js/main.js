import { buildModel } from './model.js';
import { SIZE, buildTree, layoutTree, nodeOf } from './layout.js';
import { createViewport } from './viewport.js';
import { createGraph } from './graph.js';
import { createCodex } from './codex.js';
import { createDetails } from './details.js';
import { createMemory } from './memory.js';
import { createTooltip } from './tooltip.js';

const REPOSITORY = 'https://github.com/kosciolek/against-the-storm-production-chains';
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
  const state = { focus: null, toggled: new Map(), makers: new Map(), detailsOpen: !narrow.matches, layout: null, lines: false, whole: false }; // lines: whether nodes are collapsed, whole: whether all of the tree was asked for
  const LINES = 'production-chains/lines';
  let usually = false; // whether nodes are collapsed on a page not seen yet
  try { usually = localStorage.getItem(LINES) === 'all'; } catch { /* blocked */ }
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
  const tooltip = createTooltip({ model, el: $('#tooltip'), viewport });

  /** Draws the tree. The node `hold` stays where it is on the screen, and everything else moves around it. */
  function draw(how) {
    state.layout = layoutTree(buildTree(model, state.focus, { toggled: state.toggled, makers: state.makers, lines: state.lines }));
    const by = graph.showTree(state.layout, how);
    if (by) viewport.hold(by);
  }
  /** Centres on what was opened, with its neighbours beside it if they fit. `whole` shows the entire tree instead. */
  function fit({ glide = true, whole = false } = {}) {
    state.whole = whole;
    if (whole || (state.lines && !narrow.matches && viewport.scaleFor(state.layout.bounds) >= 0.6)) { viewport.fit(state.layout.bounds, { glide }); return; }
    const { x, y, w, h } = state.layout.center;
    if (state.focus.kind === 'good') { // the recipe, with what is next to it if there is room
      const [{ up, down }] = state.layout.center.rows;
      const next = new Set([...down ?? [], ...up.flatMap((s) => s.boxes).flatMap((b) => b.rows).flatMap((row) => row.up ?? [])]);
      const beside = state.layout.boxes.filter((b) => next.has(b.stack));
      const across = Math.max(w / 2, ...beside.flatMap((b) => [-b.x, b.x + b.w]));
      const top = state.layout.badge.y - SIZE.badge.frame;
      const own = { x, y: top, w, h: y + h - top }; // with its icon
      const middle = top + own.h / 2;
      const reach = Math.max(own.h / 2, ...beside.flatMap((b) => [middle - b.y, b.y + b.h - middle]));
      const least = Math.min(0.57, viewport.scaleFor(own) - 0.001); // if the recipe is that small anyway, what is beside it costs nothing
      const views = narrow.matches ? [] : [
        { least: 0.66, x: -across, y: middle - reach, w: 2 * across, h: 2 * reach },
        { ...own, least, x: -across, w: 2 * across },
        ...(down ? [] : [{ ...own, least, x: -across, w: across + w / 2 }]), // without uses, the ingredients may take their side
      ];
      viewport.fit(views.find((v) => viewport.scaleFor(v) >= v.least) ?? own, { glide });
      return;
    }
    const zoom = narrow.matches ? { floor: 0.55, least: 0.55, column: 0.55 } : { floor: 0.75, least: 0.57, column: 0.66 };
    const stacks = new Set(state.layout.center.rows.flatMap((row) => [...(row.up ?? []), ...(row.down ?? [])]));
    const first = state.layout.boxes.filter((b) => stacks.has(b.stack));
    const spare = 20; // backdrops and arrows may reach into the margin of the view
    const beside = Math.max(SIZE.boxWidth.up + SIZE.gap, ...first.flatMap((b) => [x - b.x, b.x + b.w - x - w])) - spare;
    const wide = { x: x - beside, y, w: w + 2 * beside, h };
    const left = { ...wide, w: w + beside };
    if (!narrow.matches && viewport.scaleFor(wide) < zoom.least && viewport.scaleFor(left) >= zoom.least) { // no room for both sides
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
    if (state.focus) memory.saveView(state.focus, { lines: state.lines, at: viewport.touched || state.whole ? viewport.place : null });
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
    const last = memory.view(focus);
    state.focus = focus;
    state.lines = last?.lines ?? usually;
    document.body.classList.add('focused');
    state.toggled = memory.load(focus);
    showDetails();
    codex.show(focus);
    tooltip.hide();
    panel.show(focus);
    draw({ fresh: true });
    graph.trace(null);
    if (last?.at) viewport.put(last.at);
    if (!last?.at || !viewport.sees(state.layout.bounds)) fit({ glide: false });
    if (byKey) $('.main, .center-list').focus({ preventScroll: true });
    byKey = false;
    document.title = `ATStorm - ${known[kind].get(id).name}`;
  }

  /** Collapses what the arrows opened, or expands all of it if nothing is open. */
  function flip(toggles) {
    const open = toggles.some((t) => t.dataset.open);
    const keys = toggles.map((t) => t.dataset.toggle);
    for (const key of keys) state.toggled.set(key, !open);
    memory.save(state.focus, state.toggled);
    draw({ hold: nodeOf(keys[0]) });
  }

  /** Collapses a node into one line, or shows all of it again. */
  function collapse(key, line) {
    state.toggled.set(`${key}|line`, line);
    memory.save(state.focus, state.toggled);
    draw({ hold: key });
  }
  /** Collapses every node, or expands every node, also those that were closed by hand. */
  function collapseAll(on) {
    state.lines = usually = on;
    try { localStorage.setItem(LINES, on ? 'all' : 'none'); } catch { /* blocked or full */ }
    for (const [key, value] of [...state.toggled]) if (key.endsWith('|line') ? on || value : !on && !value) state.toggled.delete(key);
    memory.save(state.focus, state.toggled);
    draw();
    fit();
  }
  $('#collapse-all').addEventListener('click', () => collapseAll(true));
  $('#expand-all').addEventListener('click', () => collapseAll(false));
  $('#fit-view').addEventListener('click', () => fit({ whole: true }));

  $('#nodes').addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-toggle]');
    const maker = e.target.closest('[data-maker]');
    const header = e.target.closest('[data-fold]');
    if (toggle) {
      flip([toggle]);
      $(`[data-toggle="${CSS.escape(toggle.dataset.toggle)}"]`)?.focus({ preventScroll: true });
    } else if (header) {
      collapse(header.dataset.fold, header.getAttribute('aria-expanded') === 'true');
    } else if (e.shiftKey && !maker) {
      const row = e.target.closest('.row');
      if (!row) return;
      e.preventDefault(); // the browser would open a new window
      const toggles = [...row.querySelectorAll('.toggle')];
      const { key, root } = row.dataset;
      if (toggles.length) flip(toggles);
      if (!e.detail) $(`.row[data-${key ? 'key' : 'root'}="${CSS.escape(key ?? root)}"] > a`)?.focus({ preventScroll: true }); // came from the keyboard
    }
    if (toggle || header) tooltip.hush(e);
    else if (!e.detail) tooltip.hide(); // from the keyboard: the popup of the focused row would cover what moves there
    if (maker) {
      const [good, building] = maker.dataset.maker.split(':');
      state.makers.set(good, building);
      draw();
    }
  });
  stage.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && !viewport.dragging) graph.trace(e.target); });
  stage.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') graph.trace(null); });
  stage.addEventListener('focusin', (e) => {
    graph.trace(e.target);
    if (!tabbed) return;
    viewport.reveal(viewport.spot(e.target.closest('.row, .maker') ?? e.target));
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

  $('#credit').innerHTML = `Unofficial fan project. Art and data © Eremite Games. ${model.data.version ? `Game version ${model.data.version}. ` : ''}<a href="${REPOSITORY}">Source</a>`;
  route();
}

start().catch((error) => {
  console.error(error);
  const el = $('#fatal');
  el.textContent = 'The game data could not be loaded. Reload the page to try again.';
  el.hidden = false;
});
