import { buildModel } from './model.js';
import { SIZE, buildTree, layoutMap, layoutTree } from './layout.js';
import { createViewport } from './viewport.js';
import { createGraph } from './graph.js';
import { createCodex } from './codex.js';
import { createDetails } from './details.js';
import { createTooltip } from './tooltip.js';
import { startRain } from './rain.js';

const REPOSITORY = 'https://github.com/kosciolek/against-the-storm-production-chains';
const $ = (selector) => document.querySelector(selector);
const narrow = matchMedia('(max-width: 860px)');

async function start() {
  const response = await fetch('data/game.json');
  if (!response.ok) throw new Error(`data/game.json: ${response.status}`);
  const model = buildModel(await response.json());
  const map = layoutMap(model);
  const stage = $('#stage');
  const world = $('#world');
  const details = $('#details');
  const known = { good: model.goods, building: model.buildings, species: model.species };
  const state = { focus: null, toggled: new Map(), makers: new Map(), detailsOpen: !narrow.matches, layout: null };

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
  const codex = createCodex({ model, tabs: $('#tabs'), viewAll: $('#view-all'), list: $('#list'), input: $('#search input') });
  const panel = createDetails({ model, body: $('#details-body') });
  const tooltip = createTooltip({ model, el: $('#tooltip'), viewport });

  function draw(fresh) {
    state.layout = layoutTree(buildTree(model, state.focus, { toggled: state.toggled, makers: state.makers }));
    graph.showTree(state.layout, fresh);
  }
  /** Centres on what was opened, with its neighbours beside it if they fit. `whole` shows the entire tree instead. */
  function fit({ glide = true, whole = false } = {}) {
    if (!state.focus) {
      const b = map.bounds;
      return viewport.fit({ x: b.x - 20, y: b.y - 20, w: b.w + 40, h: b.h + 40 }, { ceiling: 1.25, floor: narrow.matches && !whole ? 0.55 : 0.2, anchor: { x: b.x, y: 0 }, glide });
    }
    if (whole) return viewport.fit(state.layout.bounds, { glide });
    const { x, y, w, h } = state.layout.center;
    const beside = SIZE.boxWidth + SIZE.gap + 20;
    return viewport.fit({ x: x - beside, y, w: w + 2 * beside, h }, { floor: narrow.matches ? 0.55 : 0.75, glide });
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
    state.toggled.clear();
    tooltip.hide();
    showDetails();
    codex.show(focus);
    if (focus) { panel.show(focus); draw(true); } else graph.showMap(map);
    graph.trace(null);
    fit({ glide: false });
    const subject = focus && known[focus.kind].get(focus.id).name;
    document.title = `${subject ? `${subject}: ` : ''}Production Chains, an Against the Storm reference`;
  }

  $('#nodes').addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-toggle]');
    const maker = e.target.closest('[data-maker]');
    if (toggle) {
      const { toggle: key, open } = toggle.dataset;
      state.toggled.set(key, !open);
      draw(false);
      const edge = !open && state.layout.edges.find((x) => x.key === key);
      if (edge) viewport.reveal({ x: Math.min(edge.x1, edge.x2) - (edge.side === 'up' ? 224 : 0), y: edge.top, w: 224 + Math.abs(edge.x1 - edge.x2), h: edge.bottom - edge.top });
      $(`[data-toggle="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
    }
    if (maker) {
      const [good, building] = maker.dataset.maker.split(':');
      state.makers.set(good, building);
      draw(false);
    }
  });
  stage.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && !viewport.dragging) graph.trace(e.target); });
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
  $('#codex').addEventListener('click', (e) => { if (e.target.closest('a')) document.body.classList.remove('codex-open'); });
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input')) return;
    if (e.key === '/') { e.preventDefault(); document.body.classList.add('codex-open'); $('#search input').focus(); }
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
