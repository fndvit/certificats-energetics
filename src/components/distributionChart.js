import * as d3 from 'npm:d3';
import * as Plot from 'npm:@observablehq/plot';

/** Default bandwidth multiplier applied on top of Silverman's rule (like `adjust` in R/seaborn). */
export const DEFAULT_BANDWIDTH_ADJUST = 0.5;

/** Number of evenly spaced points at which the density is sampled. */
const GRID_SIZE = 120;

/** Chart geometry, shared with the hover marker CSS. */
export const DISTRIBUTION_HEIGHT = 128;
export const DISTRIBUTION_MARGIN_TOP = 38;

/**
 * Builds the transform between data values and the space the KDE is computed in.
 * Log-binned indicators (very skewed, e.g. total emissions) use log10 space.
 *
 * @param {Object} indicator - Emissions indicator metadata
 * @param {number[]} values - Raw values for the full distribution
 * @returns {{toX: (v:number)=>number, domain: [number, number], isLog: boolean}}
 */
export function distributionScale(indicator, values) {
  const isLog = indicator.binOperation === 'logarithmic';
  const toX = isLog ? (v) => Math.log10(v) : (v) => v;
  const xs = cleanValues(values, isLog).map(toX);
  const domain = d3.extent(xs);
  return { toX, domain, isLog };
}

/** Keeps finite values (and strictly positive ones in log space). */
function cleanValues(values, isLog) {
  return values.filter((v) => v != null && Number.isFinite(v) && (!isLog || v > 0));
}

/**
 * Picks a KDE bandwidth that avoids oversmoothing:
 * 1. Robust Silverman base: 0.9 · min(σ, IQR/1.34) · n^-0.2
 * 2. Scaled by `adjust` (default 0.5)
 * 3. Capped at half the median class width, so classes don't get smeared into their neighbours
 *    (median, not min: with few features CKmeans makes near-empty classes that would
 *    otherwise force the bandwidth to zero)
 * 4. Floored at 0.25 × Silverman (and span/200), so small sets never collapse into spikes
 *
 * @param {number[]} xs - Values in transformed space (sorted or not)
 * @param {number[]} classStops - Class boundaries in transformed space, including min and max
 * @param {number} adjust - Multiplier on the Silverman bandwidth
 * @returns {number} Bandwidth in transformed space
 */
export function chooseBandwidth(xs, classStops, adjust = DEFAULT_BANDWIDTH_ADJUST) {
  const sorted = Float64Array.from(xs).sort();
  const n = sorted.length;
  const span = sorted[n - 1] - sorted[0] || 1;
  const floor = span / 200;
  if (n < 2) return floor;


  const sigma = d3.deviation(sorted) || 0;
  const iqr = (d3.quantileSorted(sorted, 0.75) - d3.quantileSorted(sorted, 0.25)) / 1.34;
  const spread = Math.min(sigma, iqr) || sigma || span;
  const silverman = 0.9 * spread * Math.pow(n, -0.2);
  let bw = silverman * adjust;

  const widths = d3.pairs(classStops, (a, b) => b - a).filter((w) => w > 0);
  if (widths.length) bw = Math.min(bw, 0.5 * d3.median(widths));

  return Math.max(bw, 0.25 * silverman, floor);
}

/**
 * Gaussian kernel density estimate, scaled by n so the area reflects the number of features.
 * Kernels are truncated at ±4 bandwidths for speed.
 *
 * @param {Float64Array} sorted - Values in transformed space, sorted ascending
 * @param {number[]} grid - Points at which to evaluate the density
 * @param {number} bw - Bandwidth
 * @returns {number[]} Density × n at each grid point
 */
export function kde(sorted, grid, bw) {
  const norm = 1 / (bw * Math.sqrt(2 * Math.PI));
  const reach = 4 * bw;
  return grid.map((x) => {
    let sum = 0;
    const lo = d3.bisectLeft(sorted, x - reach);
    const hi = d3.bisectRight(sorted, x + reach);
    for (let i = lo; i < hi; i++) {
      const u = (x - sorted[i]) / bw;
      sum += Math.exp(-0.5 * u * u);
    }
    return sum * norm;
  });
}

/**
 * Samples the density and tags each point with its class, adding points at each class
 * threshold to both neighbouring segments so the coloured areas touch without gaps.
 *
 * @returns {{x:number, y:number, cls:number}[]}
 */
function distributionSeries(xs, grid, thresholdsX, bw, nClasses) {
  if (!xs.length) return [];
  const sorted = Float64Array.from(xs).sort();
  const ys = kde(sorted, grid, bw);
  const classOf = (x) => Math.min(d3.bisectRight(thresholdsX, x), nClasses - 1);

  const rows = [];
  grid.forEach((x, i) => {
    const cls = classOf(x);
    const isBoundary = i > 0 && thresholdsX.includes(x);
    if (isBoundary && cls > 0) rows.push({ x, y: ys[i], cls: cls - 1 });
    rows.push({ x, y: ys[i], cls });
  });
  return rows;
}

/**
 * Renders the distribution of the income-filtered features, coloured by emissions class.
 * The x domain zooms to the filtered values. No axes; x range is [0, width] so the hover
 * marker can be positioned with a percentage.
 *
 * @param {Object} options
 * @param {Object} options.indicator - Emissions indicator metadata
 * @param {number[]} options.allValues - Raw values for every feature at the current level
 *   (used for the bandwidth, so smoothing doesn't change as the filter moves)
 * @param {number[]} options.filteredValues - Raw values for features inside the income range
 * @param {number[]} options.thresholds - Class thresholds (raw values)
 * @param {string[]} options.colors - Class colours
 * @param {number} options.width - Chart width in px
 * @returns {SVGElement}
 */
export function distributionChart({ indicator, allValues, filteredValues, thresholds, colors, width }) {
  const full = distributionScale(indicator, allValues);
  const { toX, isLog } = full;
  const allX = cleanValues(allValues, isLog).map(toX);
  let filteredX = cleanValues(filteredValues, isLog).map(toX);
  if (!filteredX.length) filteredX = allX;

  // Full threshold list drives class assignment, so colours match the map at any zoom
  const thresholdsX = thresholds.filter((t) => !isLog || t > 0).map(toX);
  const [f0, f1] = full.domain;
  const fullStops = [f0, ...thresholdsX.filter((t) => t > f0 && t < f1), f1];
  const bw = chooseBandwidth(allX, fullStops, indicator.bandwidthAdjust ?? DEFAULT_BANDWIDTH_ADJUST);

  let [d0, d1] = d3.extent(filteredX);
  if (d0 === d1) [d0, d1] = [d0 - bw, d1 + bw];

  const step = (d1 - d0) / (GRID_SIZE - 1);
  const grid = Array.from({ length: GRID_SIZE }, (_, i) => d0 + i * step);
  grid.push(...thresholdsX.filter((t) => t > d0 && t < d1));
  grid.sort((a, b) => a - b);

  const series = distributionSeries(filteredX, grid, thresholdsX, bw, colors.length);
  const yMax = d3.max(series, (d) => d.y) || 1;

  return Plot.plot({
    width,
    height: DISTRIBUTION_HEIGHT,
    marginTop: DISTRIBUTION_MARGIN_TOP,
    marginRight: 0,
    marginBottom: 0,
    marginLeft: 0,
    x: { axis: null, domain: [d0, d1] },
    y: { axis: null, domain: [0, yMax] },
    marks: [
      // y1/y2 (not y) so Plot doesn't stack the duplicated boundary points into spikes
      // One mark per class, so the hover marker can dim every class but the feature's own
      ...colors.map((color, i) =>
        Plot.areaY(
          series.filter((d) => d.cls === i),
          {
            x: 'x',
            y1: 0,
            y2: 'y',
            fill: color,
            curve: 'linear',
            className: `distribution-class distribution-class-${i}`
          }
        )
      ),
      Plot.ruleY([0], { stroke: '#b9b9b9' })
    ]
  });
}

/**
 * Horizontal position of a value in the chart, as a percentage of its width.
 *
 * @param {{toX: Function, domain: [number, number], isLog: boolean}} scale - From distributionScale()
 * @param {number} value - Raw value to place
 * @returns {{pos: number, side: 'below'|'above'|null}|null} pos is 0–100; side says which end an
 *   out-of-domain value lies beyond. null if the value can't be placed.
 */
export function markerPosition({ toX, domain, isLog }, value) {
  if (value == null || !Number.isFinite(value) || (isLog && value <= 0)) return null;
  const [d0, d1] = domain;
  const x = toX(value);
  if (x < d0) return { pos: 0, side: 'below' };
  if (x > d1) return { pos: 100, side: 'above' };
  if (d1 === d0) return { pos: 50, side: null };
  return { pos: ((x - d0) / (d1 - d0)) * 100, side: null };
}
