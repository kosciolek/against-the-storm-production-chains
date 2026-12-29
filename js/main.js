import { buildModel } from './model.js';
import { SIZE, buildTree, layoutTree } from './layout.js';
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
  const state = { focus: null, toggled: new Map(), makers: new Map(), detailsOpen: !narrow.matches, layout: null, lines: false, variant: 'b' };
  const LINES = 'production-chains/lines';
  try { state.lines = localStorage.getItem(LINES) === 'all'; } catch { /* blocked */ }
  state.variant = /^[abc]$/.exec(new URLSearchParams(location.search).get('collapse'))?.[0] ?? null; // being tried out: only with ?collapse=a, b or c in the address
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
      bottom: pad + (narrow.matches ? 52 + (open ? details.offsetHeight : 0) : state.variant ? 36 : 0), // the buttons at the bottom of a phone
    };
  });
  const graph = createGraph({ model, nodes: $('#nodes'), edges: $('#edges'), world });
  const codex = createCodex({ model, tabs: $('#tabs'), list: $('#list'), input: $('#search input') });
  const panel = createDetails({ model, body: $('#details-body') });
  const tooltip = createTooltip({ model, el: $('#tooltip'), viewport });

  function draw(fresh) {
    state.layout = layoutTree(buildTree(model, state.focus, { toggled: state.toggled, makers: state.makers, lines: state.lines, variant: state.variant }));
    if (!state.variant) state.layout.folds = [];
    graph.showTree(state.layout, fresh);
  }
  /** Centres on what was opened, with its neighbours beside it if they fit. `whole` shows the entire tree instead. */
  function fit({ glide = true, whole = false } = {}) {
    if (whole || (state.variant && state.lines && !narrow.matches && viewport.scaleFor(state.layout.bounds) >= 0.6)) { viewport.fit(state.layout.bounds, { glide }); return; }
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
      const views = narrow.matches ? [] : [
        { least: 0.66, x: -across, y: middle - reach, w: 2 * across, h: 2 * reach },
        { ...own, least: 0.57, x: -across, w: 2 * across },
        ...(down ? [] : [{ ...own, least: 0.57, x: -across, w: across + w / 2 }]), // without uses, the ingredients may take their side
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

  function route() {
    const [, kind, id] = /^#\/(good|building|species)\/([^/]+)$/.exec(location.hash) ?? [];
    if (!known[kind]?.has(id)) { // no address, or an unknown one
      history.replaceState(null, '', MAIN_PAGE);
      route();
      return;
    }
    const focus = { kind, id };
    state.focus = focus;
    document.body.classList.add('focused');
    state.toggled = memory.load(focus);
    folded.clear();
    showDetails();
    codex.show(focus);
    tooltip.hide();
    panel.show(focus);
    draw(true);
    graph.trace(null);
    fit({ glide: false });
    if (byKey) $('.main, .center-list').focus({ preventScroll: true });
    byKey = false;
    document.title = `ATStorm - ${known[kind].get(id).name}`;
  }

  /** Collapses what the arrows opened, or expands all of it if nothing is open. */
  function flip(toggles) {
    const open = toggles.some((t) => t.dataset.open);
    const keys = toggles.map((t) => t.dataset.toggle);
    const from = state.layout.spots.get(keys[0]);
    for (const key of keys) state.toggled.set(key, !open);
    memory.save(state.focus, state.toggled);
    draw(false);
    const lines = open ? [] : state.layout.edges.filter((x) => keys.includes(x.key));
    const to = state.layout.spots.get(keys[0]);
    if (!lines.length) { viewport.follow(from, to, to); return; }
    const [left, right] = [Math.min(...lines.map((x) => Math.min(x.outer, x.x2))), Math.max(...lines.map((x) => Math.max(x.outer, x.x2)))];
    const [top, bottom] = [Math.min(...lines.map((x) => x.top)), Math.max(...lines.map((x) => x.bottom))];
    viewport.follow(from, to, { x: left, y: top, w: right - left, h: bottom - top });
  }

  const folded = new Map(); // node -> the view before and after it was collapsed or expanded
  const same = (a, b) => a.x === b.x && a.y === b.y && a.k === b.k;

  /** Collapses a node into one line, or shows all of it again. Its corner stays where it was, and doing the opposite brings the view back. */
  function collapse(key, line) {
    const at = `${key}|line`;
    const view = viewport.now;
    const from = state.layout.spots.get(at);
    if (line === state.lines) state.toggled.delete(at);
    else state.toggled.set(at, line);
    memory.save(state.focus, state.toggled);
    draw(false);
    const last = folded.get(key);
    if (last && same(last.after, view)) { folded.delete(key); viewport.restore(last.before); return; }
    const to = state.layout.spots.get(at);
    const wider = key.startsWith('up') ? from.w - to.w : 0; // it grows away from the centre
    const taller = line ? (from.h - to.h) / 2 : 0;
    viewport.follow({ ...from, x: from.x + wider, y: from.y + taller }, to, to);
    folded.set(key, { before: view, after: viewport.now });
  }
  function collapseAll(on) {
    state.lines = on;
    try { localStorage.setItem(LINES, on ? 'all' : 'none'); } catch { /* blocked or full */ }
    for (const key of [...state.toggled.keys()]) if (key.endsWith('|line')) state.toggled.delete(key);
    memory.save(state.focus, state.toggled);
    folded.clear();
    showTry();
    draw(false);
    fit();
  }
  function showTry() {
    $('#collapse-all').hidden = $('#variants').hidden = !state.variant;
    for (const b of document.querySelectorAll('[data-variant]')) b.setAttribute('aria-pressed', b.dataset.variant === state.variant);
    $('#collapse-all').textContent = state.lines ? 'Expand all' : 'Collapse all';
  }
  $('#collapse-all').addEventListener('click', () => collapseAll(!state.lines));
  $('#variants').addEventListener('click', (e) => {
    const variant = e.target.closest('[data-variant]')?.dataset.variant;
    if (!variant) return;
    state.variant = variant;
    history.replaceState(null, '', `?collapse=${variant}${location.hash}`);
    if (state.layout.folds.some((f) => f.line)) { showTry(); draw(false); fit(); } else collapseAll(true); // so that the difference shows
  });

  $('#nodes').addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-toggle]');
    const maker = e.target.closest('[data-maker]');
    const fold = e.target.closest('[data-fold]')?.dataset.fold;
    const unfold = e.target.closest('[data-unfold]')?.dataset.unfold;
    if (toggle) {
      flip([toggle]);
      $(`[data-toggle="${CSS.escape(toggle.dataset.toggle)}"]`)?.focus({ preventScroll: true });
    } else if (fold || unfold) {
      collapse(fold || unfold, Boolean(fold));
      if (!e.detail) $(`[data-${fold ? 'unfold' : 'fold'}="${CSS.escape(fold || unfold)}"]`)?.focus({ preventScroll: true });
    } else if (e.shiftKey && !maker) {
      const row = e.target.closest('.row');
      if (!row) return;
      e.preventDefault(); // the browser would open a new window
      const toggles = [...row.querySelectorAll('.toggle')];
      const { key, root } = row.dataset;
      if (toggles.length) flip(toggles);
      if (!e.detail) $(`.row[data-${key ? 'key' : 'root'}="${CSS.escape(key ?? root)}"] > a`)?.focus({ preventScroll: true }); // came from the keyboard
    }
    if (toggle || fold || unfold) tooltip.hush(e);
    else if (!e.detail) tooltip.hide(); // from the keyboard: the popup of the focused row would cover what moves there
    if (maker) {
      const [good, building] = maker.dataset.maker.split(':');
      state.makers.set(good, building);
      draw(false);
    }
  });
  stage.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && !viewport.dragging) graph.trace(e.target); });
  stage.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') graph.trace(null); });
  stage.addEventListener('focusin', (e) => {
    graph.trace(e.target);
    if (!tabbed) return;
    const spot = viewport.spot(e.target.closest('.row, .maker') ?? e.target);
    viewport.follow(spot, spot, spot);
  });
  stage.addEventListener('focusout', (e) => { if (!stage.contains(e.relatedTarget)) graph.trace(null); });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && !e.detail && !e.ctrlKey && !e.metaKey && !e.shiftKey && a.hash !== location.hash && (drawer.matches || !a.closest('#codex'))) byKey = true;
  });
  $('#zoom').addEventListener('click', (e) => {
    const how = e.target.closest('[data-zoom]')?.dataset.zoom;
    if (how === 'fit') fit({ whole: true });
    else if (how) viewport.zoom(how === 'in' ? 1.3 : 1 / 1.3);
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
  let resizing;
  addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (!viewport.touched || !viewport.sees(state.layout.bounds)) fit(); }, 120); });

  $('#credit').innerHTML = `Unofficial fan project. Art and data © Eremite Games. ${model.data.version ? `Game version ${model.data.version}. ` : ''}<a href="${REPOSITORY}">Source</a>`;
  showTry();
  route();
}

start().catch((error) => {
  console.error(error);
  const el = $('#fatal');
  el.textContent = 'The game data could not be loaded. Reload the page to try again.';
  el.hidden = false;
});
