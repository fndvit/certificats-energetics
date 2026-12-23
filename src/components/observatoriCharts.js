import * as d3 from 'npm:d3';
import * as Plot from 'npm:@observablehq/plot';
import { emissionsColorScheme, qualifColorScheme } from './colors.js';
import { dec, fmt, nomMunicipi } from './format.js';

/** Static charts of the Observatori page. The interactive ones are in observatoriExplorer.js. */

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

const TEXT = '#58595a';
const STYLE = { fontFamily: 'var(--sans-serif)', fontSize: '13px' };

function describe(plot, label) {
  plot.setAttribute('role', 'img');
  plot.setAttribute('aria-label', label);
  return plot;
}

/** Tip options that draw it in the middle of the chart, above the pointed mark or below it near the top. */
const CENTRED_TIP = {
  anchor: 'middle',
  render(index, scales, values, dimensions, context, next) {
    const { x1, x2, ...rest } = values; // bars' own horizontal position
    const band = scales.x?.bandwidth?.() ?? 0; // Plot adds half of it to x
    const x = new Float64Array(values.channels.line0.value.length).fill((dimensions.width - band) / 2);
    const y = values.y && Float64Array.from(values.y, (d) => (d < 105 ? d + 60 : d - 60));
    return next(index, scales, { ...rest, x, ...(y && { y }) }, dimensions, context);
  }
};

/**
 * Tooltip like the explorer timeline's: bold label, then value. The first line has no label
 * and is made bold in dashboard.css.
 * @param {(d: Object) => string} title - First line
 * @param {Object<string, (d: Object) => string|null>} lines - Text per label; null leaves the line out
 * @param {number} width - Chart width; on narrow ones the tooltip is centred so it isn't cut
 * @returns {{channels: Object, tip: Object}} Mark options
 */
function labelledTip(title, lines, width) {
  const entries = [['', title], ...Object.entries(lines)];
  return {
    channels: Object.fromEntries(entries.map(([label, value], i) => [`line${i}`, { value, label }])),
    // The chart's own channels are already visible or repeated in the lines
    tip: { lineWidth: 32, format: { x: false, y: false, fx: false, fy: false, fill: false, r: false }, ...(width < 520 && CENTRED_TIP) }
  };
}

/**
 * Share of properties with each letter.
 * @param {{qual: number, n: number}[]} rows - One row per letter (1 = A … 7 = G)
 * @param {Object} options
 * @param {string} options.label - Used in the accessible description
 * @param {number} options.max - Highest share (0–100), shared so two charts can be compared
 * @param {number} options.width
 */
export function qualificationBars(rows, { label, max, width }) {
  const total = d3.sum(rows, (d) => d.n);
  const data = rows.map((d) => ({ letter: LETTERS[d.qual - 1], n: d.n, share: (100 * d.n) / total }));
  return describe(
    Plot.plot({
      width,
      height: 270,
      marginLeft: 24,
      marginRight: 58,
      marginTop: 4,
      marginBottom: 4,
      style: STYLE,
      x: { axis: null, domain: [0, max] },
      y: { domain: LETTERS, label: null, tickSize: 0, padding: 0.12 },
      color: { domain: LETTERS, range: qualifColorScheme },
      marks: [
        Plot.barX(data, {
          x: 'share',
          y: 'letter',
          fill: 'letter',
          ...labelledTip((d) => d.letter, {
            Immobles: (d) => fmt(d.n),
            Percentatge: (d) => `${dec(d.share)} %`
          }, width)
        }),
        Plot.text(data, {
          x: 'share',
          y: 'letter',
          text: (d) => `${dec(d.share)} %`,
          textAnchor: 'start',
          dx: 6,
          fontWeight: 700,
          fill: TEXT
        })
      ]
    }),
    `${label}. ${data.map((d) => `${d.letter}: ${dec(d.share)} %`).join('; ')}.`
  );
}

const OLD_CODE_COLOR = '#6e6e6e';
const NEW_CODE_COLOR = '#df2d5f';

/**
 * Average emissions of homes under each building code, oldest to newest.
 * @param {{normativa: string, emissions: number, pisos: number, cases: number, n: number}[]} rows
 *   `pisos` and `cases` are the averages of flats and houses, shown in the tooltip
 * @param {{order: string[], highlight: string[], width: number}} options - Codes from oldest to
 *   newest, and the ones drawn in the accent color
 */
export function buildingCodeColumns(rows, { order, highlight, width }) {
  const narrow = width < 640;
  const kg = (value) => `${dec(value)} kg CO₂/m² l’any`;
  return describe(
    Plot.plot({
      width,
      height: 340,
      marginLeft: 0,
      marginRight: 0,
      marginTop: 28,
      marginBottom: narrow ? 48 : 32,
      style: STYLE,
      x: { domain: order, padding: narrow ? 0.15 : 0.3 },
      y: { axis: null, domain: [0, d3.max(rows, (d) => d.emissions)] },
      marks: [
        Plot.axisX({ label: null, tickSize: 0, lineWidth: narrow ? 5 : 12, fontSize: narrow ? 12 : 14 }),
        Plot.barY(rows, {
          x: 'normativa',
          y: 'emissions',
          fill: (d) => (highlight.includes(d.normativa) ? NEW_CODE_COLOR : OLD_CODE_COLOR),
          ...labelledTip((d) => d.normativa, {
            'Emissions mitjanes': (d) => kg(d.emissions),
            Pisos: (d) => kg(d.pisos),
            'Cases unifamiliars': (d) => kg(d.cases),
            'Habitatges certificats': (d) => fmt(d.n)
          }, width)
        }),
        Plot.text(rows, {
          x: 'normativa',
          y: 'emissions',
          text: (d) => dec(d.emissions, 0),
          dy: -14,
          fill: TEXT,
          fontSize: 18,
          fontWeight: 700
        })
      ]
    }),
    `Emissions mitjanes per normativa. ${rows.map((d) => `${d.normativa}: ${dec(d.emissions)}`).join('; ')}.`
  );
}

const BEESWARM_HEIGHT = 860;
const BEESWARM_MARGIN = { top: 24, bottom: 44 };
const MIN_SPAN = 6; // kg CO₂/m², so a few similar municipalities don't look far apart

/** Extent of the averages shown, widened to at least `MIN_SPAN`. */
function emissionsDomain(rows) {
  const [min, max] = d3.extent(rows, (d) => d.emissions);
  const extra = Math.max(0, MIN_SPAN - (max - min)) / 2;
  return [min - extra, max + extra];
}

/**
 * Largest radius (up to `limit`) that keeps the most crowded part of every zone inside its row.
 * Estimates the height of the pile around each circle from the area of its neighbours.
 */
function fittingRadius(rows, { minRadius, limit, domain, innerWidth, rowHeight }) {
  const maxTotal = d3.max(rows, (d) => d.total);
  const zones = d3.groups(rows, (d) => d.zona).map(([, v]) => v);
  const windowWidth = 60;
  const packing = 0.45; // share of the pile covered by circles, measured on the rendered chart
  const fits = (radius) => {
    const x = d3.scaleLinear(domain, [radius, innerWidth - radius]);
    const r = d3.scaleSqrt([0, maxTotal], [minRadius, radius]);
    return zones.every((zone) => {
      const circles = zone.map((d) => ({ x: x(d.emissions), area: Math.PI * r(d.total) ** 2 }));
      return circles.every((c) => {
        const near = circles.filter((d) => Math.abs(d.x - c.x) <= windowWidth / 2);
        return near.length === 1 || d3.sum(near, (d) => d.area) / windowWidth / packing <= rowHeight;
      });
    });
  };
  let radius = limit;
  while (radius > minRadius + 1 && !fits(radius)) radius -= 0.5;
  return radius;
}

/**
 * One circle per municipality, in a row per climate zone.
 * @param {Object[]} rows - {zona, nom, poblacio, n, emissions, total}
 * @param {Object} options
 * @param {{zona: string}[]} options.zones - Every zone, in order, so the rows stay put when filtering
 * @param {Object<string, string>} options.images - Thumbnail URL per zone
 * @param {[number, number]} options.colorDomain - Fixed, so a color always means the same emissions.
 *   The x axis and the radii adapt to `rows` instead.
 * @param {number} options.width
 */
export function climateBeeswarm(rows, { zones, images, colorDomain, width }) {
  const narrow = width < 640;
  const marginLeft = narrow ? 64 : 150;
  const marginRight = 16;
  const thumb = narrow ? 54 : 100;
  const domain = emissionsDomain(rows);
  const [minRadius, limit] = narrow ? [0.6, 9] : width < 900 ? [1, 15] : [1.5, 22];
  const maxRadius = fittingRadius(rows, {
    minRadius,
    limit,
    domain,
    innerWidth: width - marginLeft - marginRight,
    rowHeight: ((BEESWARM_HEIGHT - BEESWARM_MARGIN.top - BEESWARM_MARGIN.bottom) / zones.length) * 0.94
  });
  // Average of the properties in the municipalities shown
  const averages = d3
    .rollups(rows, (v) => d3.sum(v, (d) => d.emissions * d.n) / d3.sum(v, (d) => d.n), (d) => d.zona)
    .map(([zona, emissions]) => ({ zona, emissions }));
  return describe(
    Plot.plot({
      width,
      height: BEESWARM_HEIGHT,
      marginLeft,
      marginRight,
      marginTop: BEESWARM_MARGIN.top,
      marginBottom: BEESWARM_MARGIN.bottom,
      style: STYLE,
      x: {
        domain,
        inset: maxRadius + 1, // circles at both ends aren't cut
        grid: true,
        ticks: narrow ? 4 : 8,
        tickSize: 0,
        label: narrow ? 'kg CO₂/m² l’any' : 'Emissions mitjanes (kg CO₂/m² l’any)',
        labelAnchor: 'center',
        labelArrow: 'none'
      },
      y: { axis: null, domain: [-1, 1] },
      fy: { axis: null, domain: zones.map((d) => d.zona), padding: 0.06 },
      r: { domain: [0, d3.max(rows, (d) => d.total)], range: [minRadius, maxRadius] },
      color: { type: 'quantize', domain: colorDomain, range: emissionsColorScheme },
      marks: [
        Plot.image(zones, {
          frameAnchor: 'left',
          fy: 'zona',
          src: (d) => images[d.zona],
          dx: -marginLeft + thumb / 2,
          width: thumb,
          height: thumb
        }),
        Plot.text(zones, {
          frameAnchor: 'left',
          fy: 'zona',
          text: 'zona',
          textAnchor: narrow ? 'middle' : 'end',
          dx: narrow ? -marginLeft + thumb / 2 : -16,
          dy: narrow ? 34 : 0,
          fontWeight: 700,
          fontSize: narrow ? 12 : 16,
          fill: TEXT
        }),
        Plot.dot(
          rows,
          Plot.dodgeY('middle', {
            x: 'emissions',
            r: 'total',
            fy: 'zona',
            fill: 'emissions',
            stroke: '#fff',
            strokeWidth: 0.6,
            ...labelledTip((d) => nomMunicipi(d.nom), {
              'Emissions mitjanes': (d) => `${dec(d.emissions)} kg CO₂/m² l’any`,
              'Emissions totals': (d) => `${fmt(Math.round(d.total / 1000))} t CO₂ l’any`,
              'Immobles certificats': (d) => fmt(d.n),
              Població: (d) => `${fmt(d.poblacio)} habitants`
            }, width)
          })
        ),
        Plot.ruleY(averages, {
          x1: domain[0],
          x2: 'emissions',
          y: 0,
          fy: 'zona',
          stroke: '#758292',
          strokeWidth: 2,
          strokeOpacity: 0.5
        }),
        Plot.dot(averages, { x: 'emissions', y: 0, fy: 'zona', r: 4, fill: '#fff', stroke: '#750000' })
      ]
    }),
    `Emissions mitjanes per zona climàtica. ${averages.map((d) => `${d.zona}: ${dec(d.emissions)}`).join('; ')}.`
  );
}
