import * as d3 from 'npm:d3';
import { html } from 'npm:htl';
import rangeSlider from 'npm:range-slider-input';
import { fmt } from './format.js';

/** Round populations from `min` to `max`, closer together at the low end (roughly logarithmic). */
function roundStops(min, max) {
  const stops = d3
    .range(0, Math.ceil(Math.log10(max)) + 1)
    .flatMap((k) => [1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9].map((m) => m * 10 ** k))
    .filter((v) => v > min && v < max);
  return [min, ...stops, max];
}

/**
 * Two-handle slider for a range of populations. Works with `Generators.input`:
 * its value is `[min, max]` and it emits `input`.
 *
 * @param {[number, number]} extent - Smallest and largest population
 * @param {Object} options
 * @param {string} options.label
 * @param {number} options.from - Initial minimum; the initial maximum is the largest population
 */
export function populationRange([min, max], { label, from }) {
  const stops = roundStops(min, max);
  const last = stops.length - 1;
  const text = html`<strong></strong>`;
  const slider = html`<div></div>`;
  const node = html`<div class="poblacio-interval">
    <span>${label}: ${text}</span>
    ${slider}
  </div>`;

  const update = (indices) => {
    node.value = indices.map((i) => stops[Math.round(i)]);
    text.textContent = `de ${fmt(node.value[0])} a ${fmt(node.value[1])} habitants`;
    slider.querySelectorAll('[role="slider"]').forEach((thumb, i) => {
      thumb.setAttribute('aria-label', i === 0 ? 'Població mínima' : 'Població màxima');
      thumb.setAttribute('aria-valuetext', `${fmt(node.value[i])} habitants`);
    });
  };

  const start = [d3.bisectLeft(stops, from), last];
  rangeSlider(slider, {
    min: 0,
    max: last,
    step: 1,
    value: start,
    onInput: (indices, user) => {
      if (!user) return;
      update(indices);
      node.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  update(start);
  return node;
}
