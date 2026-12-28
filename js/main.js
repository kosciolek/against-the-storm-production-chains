import { buildModel } from './model.js';
import { SIZE, buildTree, layoutTree } from './layout.js';
import { createViewport } from './viewport.js';
import { createGraph } from './graph.js';
import { createCodex } from './codex.js';
import { createDetails } from './details.js';
import { createMemory } from './memory.js';
import { createTooltip } from './tooltip.js';
import { startRain } from './rain.js';

const REPOSITORY = 'https://github.com/kosciolek/against-the-storm-production-chains';
const $ = (selector) => document.querySelector(selector);
const narrow = matchMedia('(max-width: 860px)');

async function start() {
  const response = await fetch('data/game.json');
  if (!response.ok) throw new Error(`data/game.json: ${response.status}`);
  const model = buildModel(await response.json());
  const stage = $('#stage');
  const world = $('#world');
  const details = $('#details');
  const known = { good: model.goods, building: model.buildings, species: model.species };
  const state = { focus: null, toggled: new Map(), makers: new Map(), detailsOpen: !narrow.matches, layout: null };

  const memory = createMemory(() => localStorage);

  const viewport = createViewport(stage, world, () => {
    const pad = narrow.matches ? 14 : 44;
    const open = !details.hidden;
    const codex = innerWidth > 1080 ? $('#codex').offsetWidth : 0;
    return {
      top: (innerWidth > 1080 ? 0 : 52) + pad, left: codex + pad,
      right: pad + (open && !narrow.matches ? details.offsetWidth : 0),
      bottom: pad + (open && narrow.matches ? details.offsetHeight : 0),
    };
  });
  const graph = createGraph({ model, nodes: $('#nodes'), edges: $('#edges'), world });
  const codex = createCodex({ model, tabs: $('#tabs'), list: $('#list'), input: $('#search input') });
  const panel = createDetails({ model, body: $('#details-body') });
  const tooltip = createTooltip({ model, el: $('#tooltip'), viewport });

  function draw(fresh) {
    state.layout = layoutTree(buildTree(model, state.focus, { toggled: state.toggled, makers: state.makers }));
    graph.showTree(state.layout, fresh);
  }
  /** Centres on what was opened, with its neighbours beside it if they fit. `whole` shows the entire tree instead. */
  function fit({ glide = true, whole = false } = {}) {
    if (!state.focus) return;
    if (whole) { viewport.fit(state.layout.bounds, { glide }); return; }
    const { x, y, w, h } = state.layout.center;
    const zoom = narrow.matches ? { floor: 0.55, least: 0.55, column: 0.55 } : { floor: 0.75, least: 0.57, column: 0.66 };
    const stacks = new Set(state.layout.center.rows.flatMap((row) => [...(row.up ?? []), ...(row.down ?? [])]));
    const first = state.layout.boxes.filter((b) => stacks.has(b.stack));
    const spare = 20; // backdrops and arrows may reach into the margin of the view
    const beside = Math.max(SIZE.boxWidth.up + SIZE.gap, ...first.flatMap((b) => [x - b.x, b.x + b.w - x - w])) - spare;
    const wide = { x: x - beside, y, w: w + 2 * beside, h };
    const reach = Math.max(h / 2, ...first.flatMap((b) => [-b.y, b.y + b.h]));
    const tall = { ...wide, y: -reach, h: 2 * reach }; // the neighbours from top to bottom, if there is room
    viewport.fit(viewport.scaleFor(tall) >= zoom.column ? tall : wide, { ...zoom, glide });
  }

  function showDetails() {
    details.hidden = !state.focus || !state.detailsOpen;
    $('#open-details').hidden = !state.focus || state.detailsOpen;
    document.body.classList.toggle('has-details', !details.hidden);
  }

  function route() {
    const [, kind, id] = location.hash.split('/');
    const focus = known[kind]?.has(id) ? { kind, id } : null;
    if (!focus && location.hash && location.hash !== '#/') history.replaceState(null, '', '#/');
    state.focus = focus;
    document.body.classList.toggle('focused', Boolean(focus));
    state.toggled = memory.load(focus);
    showDetails();
    codex.show(focus);
    tooltip.hide();
    if (focus) { panel.show(focus); draw(true); } else graph.clear();
    graph.trace(null);
    fit({ glide: false });
    const subject = focus && known[focus.kind].get(focus.id).name;
    document.title = `${subject ? `${subject}: ` : ''}Production Chains, an Against the Storm reference`;
  }

  /** Collapses what the arrows opened, or expands all of it if nothing is open. */
  function flip(toggles) {
    const open = toggles.some((t) => t.dataset.open);
    const keys = toggles.map((t) => t.dataset.toggle);
    for (const key of keys) state.toggled.set(key, !open);
    memory.save(state.focus, state.toggled);
    draw(false);
    const lines = open ? [] : state.layout.edges.filter((x) => keys.includes(x.key));
    if (!lines.length) return;
    const width = (x) => SIZE.boxWidth[x.side] + 2 * SIZE.groupPad;
    const [left, right] = [Math.min(...lines.map((x) => (x.side === 'up' ? x.x1 - width(x) : x.x2))), Math.max(...lines.map((x) => (x.side === 'up' ? x.x2 : x.x1 + width(x))))];
    const [top, bottom] = [Math.min(...lines.map((x) => x.top)), Math.max(...lines.map((x) => x.bottom))];
    viewport.reveal({ x: left, y: top, w: right - left, h: bottom - top });
  }

  $('#nodes').addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-toggle]');
    const maker = e.target.closest('[data-maker]');
    if (toggle) {
      flip([toggle]);
      $(`[data-toggle="${CSS.escape(toggle.dataset.toggle)}"]`)?.focus({ preventScroll: true });
    } else if (e.shiftKey && !maker) {
      const row = e.target.closest('.row, .card');
      if (!row) return;
      e.preventDefault(); // the browser would open a new window
      const toggles = [...row.querySelectorAll('.toggle')];
      const { key } = row.dataset;
      if (toggles.length) flip(toggles);
      if (key && !e.detail) $(`.row[data-key="${CSS.escape(key)}"] > a`)?.focus({ preventScroll: true }); // came from the keyboard
    }
    if (maker) {
      const [good, building] = maker.dataset.maker.split(':');
      state.makers.set(good, building);
      draw(false);
    }
  });
  stage.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && !viewport.dragging) graph.trace(e.target); });
  stage.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') graph.trace(null); });
  stage.addEventListener('focusin', (e) => graph.trace(e.target));
  $('#zoom').addEventListener('click', (e) => {
    const how = e.target.closest('[data-zoom]')?.dataset.zoom;
    if (how === 'fit') fit({ whole: true });
    else if (how) viewport.zoom(how === 'in' ? 1.3 : 1 / 1.3);
  });
  const setDetails = (open) => { state.detailsOpen = open; showDetails(); fit(); };
  $('#close-details').addEventListener('click', () => setDetails(false));
  $('#open-details').addEventListener('click', () => setDetails(true));
  $('#open-codex').addEventListener('click', () => document.body.classList.toggle('codex-open'));
  stage.addEventListener('pointerdown', () => document.body.classList.remove('codex-open'));
  $('#codex').addEventListener('click', (e) => {
    if (!e.target.closest('a')) return;
    document.body.classList.remove('codex-open');
    if (innerWidth <= 1080) $('#search input').blur(); // the list is a drawer: close the keyboard with it
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/') { e.preventDefault(); document.body.classList.add('codex-open'); $('#search input').focus(); $('#search input').select(); }
    if (e.target.matches('input')) return;
    if (e.key === 'Escape' && state.focus) location.hash = '#/';
  });
  addEventListener('hashchange', route);
  let resizing;
  addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => fit(), 120); });

  $('#credit').innerHTML = `Unofficial fan project. Art and data © Eremite Games. Game version ${model.data.version}. <a href="${REPOSITORY}">Source</a>`;
  route();
  startRain($('#rain'));
}

start().catch((error) => {
  console.error(error);
  const el = $('#fatal');
  el.textContent = 'The game data could not be loaded. Reload the page to try again.';
  el.hidden = false;
});
