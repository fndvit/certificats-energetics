import { html } from 'npm:htl';
import { clausePoint, makeClient } from 'npm:@uwdata/mosaic-core';
import { qualifColorScheme } from './colors.js';
import { dec, fmt, nomMunicipi, pct } from './format.js';
import { LETTERS } from './observatoriCharts.js';

/**
 * Cross-filtered explorer of the Observatori page (Mosaic vgplot over DuckDB).
 * Every chart reads `TABLE` and is filtered by the selections of all the others.
 */

const TABLE = 'explorador';
const BAR_COLOR = '#6e6e6e'; // bars without a color scale of their own

/** "12.345", computed in DuckDB because Mosaic's own number labels are in English format. */
const countLabel = (vg) => vg.sql`format('{:t.}', count(*))`;

/** Keeps a Mosaic plot as wide as its container without rebuilding it (which would lose the filters). */
function fitWidth(plot) {
  const host = html`<div class="explorer-plot">${plot}</div>`;
  let previous = 0;
  new ResizeObserver(([entry]) => {
    const width = Math.floor(entry.contentRect.width);
    if (width < 200 || width === previous) return; // under 200px the page is still being laid out
    previous = width;
    plot.value.setAttribute('width', width);
    plot.value.update();
  }).observe(host);
  return host;
}

/**
 * Horizontal bars that filter the rest of the explorer when clicked.
 * @param {Object} vg - vgplot API context
 * @param {Object} options
 * @param {string} [options.table] - `TABLE`, or a view of it with fewer rows
 * @param {string} options.column - Column with numeric category codes
 * @param {Object} options.as - Selection the clicks update
 * @param {Object} options.filterBy - Selection that filters the bars
 * @param {number[]} options.domain - Codes, top to bottom
 * @param {(code: number) => string} options.label
 * @param {string[]} [options.colors] - One per code; `BAR_COLOR` if omitted
 * @param {number} [options.marginLeft]
 * @param {number} [options.height] - 30px per bar if omitted
 */
export function filterBars(vg, { table = TABLE, column, as, filterBy, domain, label, colors, marginLeft = 24, height = domain.length * 30 + 8 }) {
  const data = () => vg.from(table, { filterBy });
  const host = fitWidth(
    vg.plot(
      vg.barX(data(), { x: vg.count(), y: column, fill: colors ? column : BAR_COLOR, inset: 1 }),
      vg.highlight({ by: as }), // interactors apply to the mark just before them
      vg.text(data(), { x: vg.count(), y: column, text: countLabel(vg), textAnchor: 'start', dx: 5, fill: '#58595a' }),
      // Invisible full-width row, so categories with a tiny bar can be clicked too.
      // The count makes Mosaic group the rows by category.
      vg.cell(data(), { y: column, title: countLabel(vg), fill: '#fff', fillOpacity: 0 }),
      vg.toggleY({ as }),
      ...(colors ? [vg.colorDomain(domain), vg.colorRange(colors)] : []),
      vg.yDomain(domain),
      vg.yTickFormat(label),
      vg.yTickSize(0),
      vg.yLabel(null),
      vg.xAxis(null),
      vg.height(height),
      vg.marginTop(4),
      vg.marginBottom(4),
      vg.marginLeft(marginLeft),
      vg.marginRight(62)
    )
  );
  host.classList.add('explorer-plot--bars');
  // Mosaic adds categories to the selection with Cmd or Shift, but not with Ctrl: pass Ctrl on as Cmd
  host.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.ctrlKey) return;
      event.stopPropagation();
      event.target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, metaKey: true }));
    },
    { capture: true }
  );
  return host;
}

/** A–G bars. If some properties have no letter, pass a `table` that leaves them out. */
export function letterBars(vg, { table, column, as, filterBy }) {
  return filterBars(vg, {
    table,
    column,
    as,
    filterBy,
    domain: [1, 2, 3, 4, 5, 6, 7],
    colors: qualifColorScheme,
    label: (d) => LETTERS[d - 1],
    height: 279 // fills the card, which is as tall as the filters beside it
  });
}

/** Properties per month; dragging selects a period. */
export function timeline(vg, { as, filterBy }) {
  const month = (d) => new Date(d).toLocaleDateString('ca-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return fitWidth(
    vg.plot(
      vg.rectY(vg.from(TABLE, { filterBy }), {
        x: vg.bin('data_entrada', { interval: 'month' }),
        y: vg.count(),
        fill: BAR_COLOR,
        inset: 0.5,
        tip: { format: { x: month, x2: false, y: (d) => fmt(Number(d)) } }
      }),
      vg.intervalX({ as }),
      vg.yGrid(true),
      vg.yTicks(4),
      vg.yTickSize(0),
      vg.yTickFormat((d) => fmt(d)),
      vg.yLabel('Immobles'),
      vg.yLabelArrow('none'),
      vg.xTickSize(0),
      vg.xLabel('Mes'),
      vg.xLabelArrow('none'),
      vg.height(200),
      vg.marginTop(24),
      vg.marginBottom(36),
      vg.marginLeft(48),
      vg.marginRight(8)
    )
  );
}

/** Headline figures for the current filters. */
export function totals(vg, { coordinator, filterBy, total }) {
  const n = html`<strong class="explorer-total-n">—</strong>`;
  const share = html`<span></span>`;
  const emissions = html`<strong>—</strong>`;
  const worst = html`<strong>—</strong>`;
  makeClient({
    coordinator,
    selection: filterBy,
    query: (filter) =>
      vg.Query.from(TABLE)
        .select({
          n: vg.count(),
          emissions: vg.avg('emissions'),
          worst: vg.sql`count(*) FILTER (WHERE qual_energia >= 5)`
        })
        .where(filter),
    queryResult: (result) => {
      const row = Array.from(result)[0];
      const count = Number(row.n);
      n.textContent = fmt(count);
      share.textContent = count === total ? 'immobles certificats' : `immobles, el ${pct(count, total)} del total`;
      emissions.textContent = count ? `${dec(row.emissions)} kg CO₂/m²` : '—';
      worst.textContent = pct(Number(row.worst), count);
    }
  });
  return html`<div class="explorer-totals" aria-live="polite">
    <div class="explorer-total">${n}${share}</div>
    <dl>
      <div><dt>Emissions mitjanes</dt><dd>${emissions}</dd></div>
      <div><dt>Amb una E, F o G d'energia</dt><dd>${worst}</dd></div>
    </dl>
  </div>`;
}

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/**
 * Province, comarca and municipality filters. Each list only offers places inside the ones above it.
 * Written by hand instead of using Mosaic's search input, which matches parts of a name
 * ("Vic" would also select "Sant Vicenç…") and only narrows by one level.
 *
 * @param {{provincia: string, comarca: string, poblacio: string, codi: string}[]} places
 * @param {{provincia: Object, comarca: Object, municipi: Object}} selections
 * @returns {HTMLElement & {reset: () => void}}
 */
export function placeFilters(places, selections) {
  const sorted = (values) => [...new Set(values)].sort((a, b) => a.localeCompare(b, 'ca'));
  const option = (value, label = value) => html`<option value=${value}>${label}</option>`;

  const provincia = html`<select></select>`;
  const comarca = html`<select></select>`;
  const list = html`<datalist id="explorer-municipis"></datalist>`;
  const municipi = html`<input type="text" list="explorer-municipis" placeholder="Escriu un municipi" autocomplete="off">`;
  let codi = null;

  const inside = () =>
    places.filter(
      (d) => (!provincia.value || d.provincia === provincia.value) && (!comarca.value || d.comarca === comarca.value)
    );

  const sources = { provincia: {}, comarca: {}, municipi: {} };
  const publish = (key, field, value) => {
    // undefined clears the filter
    selections[key].update(clausePoint(field, value || undefined, { source: sources[key] }));
  };

  function fillComarques() {
    const previous = comarca.value;
    const names = sorted(places.filter((d) => !provincia.value || d.provincia === provincia.value).map((d) => d.comarca));
    comarca.replaceChildren(option('', 'Totes'), ...names.map((d) => option(d)));
    comarca.value = names.includes(previous) ? previous : '';
    if (previous && !comarca.value) publish('comarca', 'comarca', null);
  }

  function fillMunicipis() {
    const available = inside();
    list.replaceChildren(...sorted(available.map((d) => nomMunicipi(d.poblacio))).map((d) => option(d)));
    if (codi && !available.some((d) => d.codi === codi)) {
      municipi.value = '';
      setMunicipi(null);
    }
  }

  function setMunicipi(next) {
    if (next === codi) return;
    codi = next;
    publish('municipi', 'codi_poblacio', codi);
  }

  provincia.append(option('', 'Totes'), ...sorted(places.map((d) => d.provincia)).map((d) => option(d)));
  fillComarques();
  fillMunicipis();

  provincia.onchange = () => {
    publish('provincia', 'provincia', provincia.value);
    fillComarques();
    fillMunicipis();
  };
  comarca.onchange = () => {
    publish('comarca', 'comarca', comarca.value);
    fillMunicipis();
  };
  const findMunicipi = () => {
    const text = plain(municipi.value);
    const match = text && inside().find((d) => plain(nomMunicipi(d.poblacio)) === text || plain(d.poblacio) === text);
    return match ? match.codi : null;
  };
  municipi.oninput = () => {
    municipi.removeAttribute('aria-invalid');
    setMunicipi(findMunicipi());
  };
  // Only complain once the person has finished typing
  municipi.onchange = () => {
    if (municipi.value.trim() && !findMunicipi()) municipi.setAttribute('aria-invalid', 'true');
  };

  const node = html`<div class="explorer-places">
    <label><span>Província</span>${provincia}</label>
    <label><span>Comarca</span>${comarca}</label>
    <label><span>Municipi</span>${municipi}</label>
    ${list}
  </div>`;
  node.reset = () => {
    provincia.value = '';
    comarca.value = '';
    municipi.value = '';
    municipi.removeAttribute('aria-invalid');
    publish('provincia', 'provincia', null);
    publish('comarca', 'comarca', null);
    setMunicipi(null);
    fillComarques();
    fillMunicipis();
  };
  return node;
}
