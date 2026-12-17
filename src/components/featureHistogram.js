import * as d3 from 'npm:d3';
import * as Plot from 'npm:@observablehq/plot';
import { qualifColorScheme, emissionsColorScheme } from './colors.js';

/** Grade letters for the ordinal qualification scale (1 = A … 7 = G). */
export const QUAL_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

/** Chart geometry. Fixed height so the card doesn't jump between features. */
const HEIGHT = 120;
const MAX_BINS = 15;

/**
 * Indexes the points (one row per property) by the feature they fall in, at each level.
 * Built in one pass over the MUNDISSEC column; call once and reuse.
 *
 * @param {Object} pointsData - Arrow table from certificats-points.parquet (needs MUNDISSEC)
 * @param {Object} municipisDict - { codi_poblacio: { codi_comarca, ... } }
 * @returns {Map<string, Int32Array>[]} One Map per level (0 = section, 1 = mun, 2 = comarca):
 *   feature id → row indices
 */
export function buildFeatureIndex(pointsData, municipisDict) {
  const col = pointsData.getChild('MUNDISSEC');
  if (!col) return null;
  const lists = [new Map(), new Map(), new Map()];
  const push = (map, key, i) => {
    const list = map.get(key);
    if (list) list.push(i);
    else map.set(key, [i]);
  };
  const n = pointsData.numRows;
  for (let i = 0; i < n; i++) {
    const section = col.get(i);
    if (section == null) continue;
    const mun = section.slice(0, 6);
    push(lists[0], section, i);
    push(lists[1], mun, i);
    const com = municipisDict[mun]?.codi_comarca;
    if (com != null) push(lists[2], String(com), i);
  }
  return lists.map((map) => new Map(Array.from(map, ([k, rows]) => [k, Int32Array.from(rows)])));
}

/**
 * Per-property values of the indicator's histogram source inside one feature.
 *
 * @param {Map<string, Int32Array>[]} index - From buildFeatureIndex()
 * @param {Object} pointsData - Arrow table from certificats-points.parquet
 * @param {number} level - 0 = section, 1 = mun, 2 = comarca
 * @param {string} id - Feature id at that level
 * @param {Object} indicator - Emissions indicator metadata (with `histogram`)
 * @returns {{values: number[], missing: number}} Valid values and the number of properties
 *   inside the feature without one
 */
export function featureValues(index, pointsData, level, id, indicator) {
  const rows = index?.[level]?.get(String(id));
  if (!rows) return { values: [], missing: 0 };

  const source = indicator.histogram.source;
  const emissions = pointsData.getChild('emissions_de_co2');
  const metres = pointsData.getChild('metres_cadastre');
  const getValue =
    source === 'emissions_totals'
      ? (i) => Number(emissions.get(i)) * Number(metres.get(i)) // same formula as data_processing.py
      : ((column) => (i) => {
          const v = column.get(i);
          return v == null ? NaN : Number(v);
        })(pointsData.getChild(source));

  const isQual = source.startsWith('qual_');
  const values = [];
  for (const i of rows) {
    const v = getValue(i);
    if (!Number.isFinite(v)) continue;
    if (isQual && (v < 1 || v > 7)) continue;
    if (!isQual && v < 0) continue;
    values.push(v);
  }
  return { values, missing: rows.length - values.length };
}

/** Short number for bin labels (1,2k / 3,4M), Catalan separators. */
const locale = d3.formatLocale({ decimal: ',', thousands: '.', grouping: [3], currency: ['', ''] });
const formatTick = (v) => {
  const abs = Math.abs(v);
  if (abs >= 1e6) return `${locale.format(',.1~f')(v / 1e6)}M`;
  if (abs >= 1e4) return `${locale.format(',.0f')(v / 1e3)}k`;
  if (abs >= 100) return locale.format(',.0f')(v);
  return locale.format(',.3~r')(v);
};
const formatCount = locale.format(',.0f');

/**
 * Adaptive bins over the feature's own values. The range is the feature's p1–p99, so one
 * outlier can't squash the rest; values beyond it are counted in the edge bins (open-ended).
 * Log-binned indicators (total emissions) are binned in log10 space; zero values (no log)
 * are counted in the first bin.
 *
 * @returns {{x0:number, x1:number, count:number, openLow:boolean, openHigh:boolean}[]}
 *   x0/x1 in raw units
 */
function adaptiveBins(values, isLog) {
  const toX = isLog ? (v) => Math.log10(v) : (v) => v;
  const fromX = isLog ? (x) => 10 ** x : (x) => x;
  const xs = (isLog ? values.filter((v) => v > 0) : values).map(toX).sort(d3.ascending);
  const zeros = values.length - xs.length;
  if (!xs.length) {
    return zeros ? [{ x0: 0, x1: 0, count: zeros, openLow: false, openHigh: false }] : [];
  }

  let lo = d3.quantileSorted(xs, 0.01);
  let hi = d3.quantileSorted(xs, 0.99);
  if (lo === hi) {
    // All (or almost all) values are equal: a single bin around them
    return [{ x0: zeros ? 0 : fromX(xs[0]), x1: fromX(xs[xs.length - 1]), count: values.length, openLow: false, openHigh: false }];
  }

  // Nice round boundaries; drop to a coarser step if rounding overshoots MAX_BINS
  let nBins = Math.min(MAX_BINS, Math.max(4, d3.thresholdSturges(xs)));
  let scale, thresholds;
  do {
    scale = d3.scaleLinear().domain([lo, hi]).nice(nBins);
    thresholds = scale.ticks(nBins).filter((t) => t > scale.domain()[0] && t < scale.domain()[1]);
    nBins--;
  } while (thresholds.length + 1 > MAX_BINS && nBins > 1);
  [lo, hi] = scale.domain();

  // Clamp into [lo, hi] so out-of-range values land in the edge bins
  const clamped = xs.map((x) => Math.min(hi, Math.max(lo, x)));
  const bins = d3.bin().domain([lo, hi]).thresholds(thresholds)(clamped);
  const last = bins.length - 1;
  return bins.map((b, i) => ({
    x0: fromX(b.x0),
    x1: fromX(b.x1),
    count: b.length + (i === 0 ? zeros : 0),
    openLow: i === 0 && (xs[0] < lo || zeros > 0),
    openHigh: i === last && xs[xs.length - 1] > hi
  }));
}

/** Full number for tooltip sentences (1.250 / 37,5), Catalan separators. */
const formatValue = (v) => (Math.abs(v) >= 100 ? locale.format(',.0f')(v) : locale.format(',.3~r')(v));

/** Gap between bars (px). Narrower charts get thinner bars. */
const BAR_GAP = 2;

/**
 * Sentence for a bar's tooltip, after the bold count: "emeten entre 20 i 30 kg CO₂/m²".
 *
 * @param {string} source - indicator.histogram.source
 * @param {Object} row - Bar: {count, label} for qualifications, {x0, x1, openLow, openHigh} for emissions
 * @returns {string}
 */
function tooltipText(source, row) {
  const one = row.count === 1;
  if (source === 'qual_energia' || source === 'qual_emissions') {
    const kind = source === 'qual_energia' ? 'energètica' : "d'emissions";
    return `${one ? 'té' : 'tenen'} qualificació ${kind} ${row.label}`;
  }
  const units = source === 'emissions_totals' ? "kg CO₂ l'any" : 'kg CO₂/m²';
  const range = row.openLow
    ? `menys de ${formatValue(row.x1)} ${units}`
    : row.openHigh
      ? `${formatValue(row.x0)} ${units} o més`
      : row.x0 === row.x1
        ? `${formatValue(row.x0)} ${units}`
        : `entre ${formatValue(row.x0)} i ${formatValue(row.x1)} ${units}`;
  return `${one ? 'emet' : 'emeten'} ${range}`;
}

/**
 * Wraps the chart with a tooltip and hover highlight. Each bar gets a full-height,
 * transparent hit area (so short bars are easy to hover); the tooltip sits above the bar,
 * kept inside the enclosing card. Mouse: shows on hover. Touch/pen: shows on tap and stays
 * until the next tap anywhere (another bar switches it).
 */
function withTooltip(svg, rows, source) {
  const wrapper = document.createElement('div');
  wrapper.className = 'feature-histogram-chart';
  const tip = document.createElement('div');
  tip.className = 'feature-histogram-tip';
  tip.hidden = true;
  wrapper.append(svg, tip);

  const bars = svg.querySelectorAll('.feature-histogram-bar rect');
  const hits = svg.querySelectorAll('.feature-histogram-hit rect');

  const show = (i) => {
    const row = rows[i];
    tip.innerHTML = '';
    const count = document.createElement('strong');
    count.textContent = formatCount(row.count);
    tip.append(count, ` ${tooltipText(source, row)}`);
    tip.hidden = false;

    wrapper.classList.add('is-hovering');
    bars.forEach((b, j) => b.classList.toggle('is-active', j === i));

    // Centred above the bar, kept inside the card (or the viewport) with an 8px inset
    const wrapRect = wrapper.getBoundingClientRect();
    const barRect = bars[i].getBoundingClientRect();
    const card = wrapper.closest('.region-card-wrapper');
    const bounds = card
      ? card.getBoundingClientRect()
      : { left: 0, right: document.documentElement.clientWidth };
    const inset = 8;
    tip.style.maxWidth = `${Math.min(260, bounds.right - bounds.left - 2 * inset)}px`;
    const centre = barRect.left + barRect.width / 2 - wrapRect.left;
    const tipWidth = tip.offsetWidth;
    const minLeft = bounds.left + inset - wrapRect.left;
    const maxLeft = bounds.right - inset - wrapRect.left - tipWidth;
    const left = Math.max(minLeft, Math.min(maxLeft, centre - tipWidth / 2));
    tip.style.left = `${left}px`;
    tip.style.top = `${barRect.top - wrapRect.top - 6}px`;
  };
  const hide = () => {
    tip.hidden = true;
    wrapper.classList.remove('is-hovering');
    bars.forEach((b) => b.classList.remove('is-active'));
  };

  hits.forEach((hit, i) => {
    hit.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && show(i));
    hit.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hide());
    hit.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      e.stopPropagation();
      show(i);
    });
  });

  // Any other tap or drag hides a tapped tooltip. Removes itself once the card re-renders.
  const onDocPointerDown = (e) => {
    if (!wrapper.isConnected) {
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      return;
    }
    if (e.pointerType === 'mouse' || tip.hidden) return;
    if ([...hits].some((h) => h.contains(e.target))) return; // the bar's own handler takes it
    hide();
  };
  document.addEventListener('pointerdown', onDocPointerDown, true);
  return wrapper;
}

/**
 * Histogram of the properties inside a feature, with a tooltip per bar.
 * Qualifications: count per grade A–G. Emissions: adaptive bins over the feature's values.
 * Bars sit in bin-index space with a fixed pixel gap between them.
 *
 * @param {Object} options
 * @param {Object} options.indicator - Emissions indicator metadata (with `histogram`)
 * @param {number[]} options.values - From featureValues()
 * @param {number} options.width - Available width in px; the chart fills it
 * @param {number} [options.height] - Chart height in px (default HEIGHT)
 * @returns {HTMLDivElement} Chart + tooltip
 */
export function featureHistogram({ indicator, values, width, height = HEIGHT }) {
  const { source, units } = indicator.histogram;
  const isQual = source.startsWith('qual_');
  const chartWidth = width;

  let rows, fill, labelMarks;
  if (isQual) {
    rows = QUAL_LABELS.map((label, i) => ({ label, i, count: 0 }));
    for (const v of values) rows[Math.round(v) - 1].count++;
    fill = (d) => qualifColorScheme[d.i];
    // Grade letter under each bar
    labelMarks = [
      Plot.text(rows, { x: (d) => d.i + 0.5, y: 0, text: 'label', dy: 11, fontSize: 11, fill: 'currentColor' })
    ];
  } else {
    const isLog = indicator.binOperation === 'logarithmic';
    // Log bin edges (10^0.1 steps) are unreadable as-is (3.162, 15.849): show them at 2
    // significant figures. Labels only; counts use the exact edges.
    const shown = isLog ? (v) => Number(v.toPrecision(2)) : (v) => v;
    rows = adaptiveBins(values, isLog).map((b, i) => ({ ...b, x0: shown(b.x0), x1: shown(b.x1), i }));
    const color = d3
      .scaleSequential(d3.interpolateRgbBasis(emissionsColorScheme))
      .domain([0, Math.max(1, rows.length - 1)]);
    fill = (d) => color(d.i);

    // Only the two ends are labelled, anchored inwards so they stay inside the chart.
    // Edge labels match the edge bars: an open-ended bin is labelled by its inner boundary.
    const tickLabel = (t) => {
      if (t === 0) {
        const first = rows[0];
        return first.openLow ? `< ${formatTick(first.x1)}` : formatTick(first.x0);
      }
      const lastRow = rows[rows.length - 1];
      const label = lastRow.openHigh ? `≥ ${formatTick(lastRow.x0)}` : formatTick(lastRow.x1);
      // Narrow charts drop the units (the caption already names them)
      return `${label}${units && chartWidth >= 200 ? ` ${units}` : ''}`;
    };
    // (an explicit axis mark replaces the default x axis)
    labelMarks = (rows.length ? [0, rows.length] : []).map((t) =>
      Plot.axisX([t], { tickFormat: tickLabel, tickSize: 0, textAnchor: t === 0 ? 'start' : 'end', label: null })
    );
  }

  const n = Math.max(1, rows.length);
  const gap = Math.min(BAR_GAP, chartWidth / n / 4); // thinner gaps on narrow charts
  const inset = gap / 2 / (chartWidth / n); // half the gap, in bin units
  const yMax = d3.max(rows, (d) => d.count) || 1;

  const svg = Plot.plot({
    width: chartWidth,
    height,
    marginTop: 4,
    marginBottom: 20,
    marginLeft: 0,
    marginRight: 0,
    x: { domain: [0, n], axis: isQual ? null : undefined },
    y: { axis: null, domain: [0, yMax] },
    marks: [
      Plot.rectY(rows, {
        x1: (d) => d.i + inset,
        x2: (d) => d.i + 1 - inset,
        y: 'count',
        fill,
        className: 'feature-histogram-bar'
      }),
      Plot.rectY(rows, {
        x1: (d) => d.i,
        x2: (d) => d.i + 1,
        y1: 0,
        y2: yMax,
        fill: 'transparent',
        className: 'feature-histogram-hit'
      }),
      ...labelMarks
    ]
  });

  return withTooltip(svg, rows, source);
}
