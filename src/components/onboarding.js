import { html, svg } from 'npm:htl';
import { qualifColorScheme } from './colors.js';

/**
 * Two-step onboarding card for the eina page (Territoris, then Clústers).
 * Shown automatically on the first visit; reopened from the "i" button in the top card.
 * The visual examples are static mock-ups that reuse the real UI's classes and colours.
 */

const STORAGE_KEY = 'eina-onboarding-seen';

export function hasSeenOnboarding() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    localStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // Storage unavailable (e.g. private mode): the card will show again next visit
  }
}

// Same glyph as InfoTooltip
const INFO_PATH =
  'M30 0C46.5685 0 60 13.4315 60 30C60 46.5685 46.5685 60 30 60C13.4315 60 0 46.5685 0 30C0 13.4315 13.4315 0 30 0ZM27.8535 25.3057V43H33.3623V25.3057H27.8535ZM30.6084 18.2676C29.5766 18.2676 28.8264 18.5019 28.3584 18.9697C27.8904 19.4377 27.6563 20.074 27.6562 20.8779V21.0039C27.6562 21.8079 27.8904 22.4497 28.3584 22.9297C28.8264 23.3977 29.5764 23.6318 30.6084 23.6318C31.6162 23.6318 32.3543 23.3976 32.8223 22.9297C33.3021 22.4617 33.542 21.8197 33.542 21.0039V20.8779C33.542 20.074 33.3023 19.4377 32.8223 18.9697C32.3543 18.5018 31.6162 18.2676 30.6084 18.2676Z';

// Demo values: positions (0–100) of the territories' ticks under the slider
const TICKS = [3, 7, 12, 15, 19, 22, 26, 29, 31, 34, 37, 39, 42, 44, 47, 49, 52, 55, 57, 60, 63, 66, 70, 74, 79, 85, 92];
const RANGE = [28, 68];

/** Step 1: one territory coloured (inside the filter), one left blank (outside it). */
function territoriesExample() {
  return html`<figure class="onboarding-example">
    <div class="onboarding-territories">
      <div class="onboarding-territory">
        <svg viewBox="0 0 80 60" width="80" height="60" aria-hidden="true">
          <path d="M8 14 L30 4 L52 10 L72 6 L76 30 L64 52 L38 56 L14 48 L4 30 Z"
            fill="${qualifColorScheme[2]}" stroke="#fff" stroke-width="1.5" />
        </svg>
        <figcaption>Dins del filtre: pintat</figcaption>
      </div>
      <div class="onboarding-territory">
        <svg viewBox="0 0 80 60" width="80" height="60" aria-hidden="true">
          <path d="M10 8 L36 6 L60 14 L74 28 L68 50 L44 54 L20 56 L6 36 Z"
            fill="none" stroke="#b9b9b9" stroke-width="1.5" stroke-dasharray="3 3" />
        </svg>
        <figcaption>Fora del filtre: sense color</figcaption>
      </div>
    </div>
  </figure>`;
}

/** Step 1: "Filtrar per" row, the real slider classes and a tick strip. */
function filterExample() {
  const [lo, hi] = RANGE;
  return html`<figure class="onboarding-example onboarding-filter" aria-hidden="true">
    <span class="choropleth-madlib-label">Filtrar per <span class="onboarding-accent">indicador socioeconòmic</span></span>
    <div class="range-slider onboarding-slider">
      <div class="range-slider__range" style="left:${lo}%; width:${hi - lo}%"></div>
      <div class="range-slider__thumb" style="left:${lo}%"></div>
      <div class="range-slider__thumb" style="left:${hi}%"></div>
    </div>
    <svg class="onboarding-ticks" viewBox="0 0 100 20" preserveAspectRatio="none" width="100%" height="20">
      ${TICKS.map(
        (x) => svg`<line x1="${x}" x2="${x}" y1="0" y2="20"
          style="stroke: ${x >= lo && x <= hi ? 'var(--accent)' : '#d9d9d9'}" stroke-width="1.5"
          vector-effect="non-scaling-stroke" />`
      )}
    </svg>
  </figure>`;
}

/** Step 2: clusters as drawn on the map (colour, white outline, white count). */
function clustersExample() {
  return html`<figure class="onboarding-example">
    <svg class="onboarding-map" viewBox="0 0 160 90" width="160" height="90" aria-hidden="true">
      <rect width="160" height="90" rx="6" fill="#eceae6" />
      <path d="M0 62 Q50 52 90 66 T160 58" fill="none" stroke="#fff" stroke-width="3" />
      <path d="M58 0 Q66 40 52 90" fill="none" stroke="#fff" stroke-width="2" />
      <circle cx="96" cy="40" r="32" fill="${qualifColorScheme[3]}" stroke="#fff" stroke-width="1.5" />
      <text x="96" y="44" text-anchor="middle" fill="#fff" font-size="12" font-weight="600">1,2k</text>
      <circle cx="30" cy="30" r="16" fill="${qualifColorScheme[5]}" stroke="#fff" stroke-width="1.5" />
      <text x="30" y="34" text-anchor="middle" fill="#fff" font-size="12" font-weight="600">86</text>
      <circle cx="40" cy="72" r="5" fill="${qualifColorScheme[1]}" stroke="#fff" stroke-width="1" />
    </svg>
    <figcaption>Un cercle = immobles propers</figcaption>
  </figure>`;
}

/** Step 2: the analysis zone and the numbers that follow it. */
function analysisZoneExample() {
  const gradient = `linear-gradient(to right, ${qualifColorScheme.join(', ')})`;
  return html`<figure class="onboarding-example onboarding-zone-example" aria-hidden="true">
    <div class="onboarding-zone">
      <div class="onboarding-zone-rect"></div>
    </div>
    <div class="onboarding-zone-stats">
      <span class="cluster-zone-title">Zona d'anàlisi — <strong class="onboarding-accent">1240 immobles</strong></span>
      <span class="cluster-zone-surface">Superfície total — <strong class="onboarding-accent">98.300m²</strong></span>
      <div class="cluster-legend">
        <div class="cluster-legend-header">
          <span class="cluster-legend-label">Qualificació mitjana d'energia</span>
          <span class="cluster-legend-value onboarding-accent">4.62</span>
        </div>
        <div class="cluster-ramp-bar" style="background:${gradient}">
          <div class="cluster-ramp-dot" style="left:60%; background:${qualifColorScheme[4]}"></div>
        </div>
      </div>
    </div>
  </figure>`;
}

const STEPS = [
  {
    title: 'Territoris: color i filtre',
    body: () => html`<p>Amb <strong>«Pintar per»</strong> tries l'<strong>indicador dels edificis</strong>:
      cada territori es pinta segons el seu valor en aquest indicador.</p>
      <p>Amb <strong>«Filtrar per»</strong> tries l'<strong>indicador socioeconòmic</strong> i, amb la
      barra, un interval de valors: només es pinten els territoris que hi entren. Cada ratlla sota la
      barra és un territori.</p>`,
    examples: () => [territoriesExample(), filterExample()]
  },
  {
    title: 'Clústers: immobles agrupats',
    body: () => html`<p>Cada cercle agrupa immobles propers: el número diu quants n'hi ha i el color,
      la seva mitjana en l'indicador dels edificis triat a <strong>«Pintar per»</strong>. Fes zoom o
      clica'l per separar-los.</p>
      <p>Només compta el que queda dins la <strong>zona d'anàlisi</strong>, el requadre discontinu: en
      moure el mapa, el nombre d'immobles, la superfície total i la mitjana es recalculen.</p>`,
    examples: () => [clustersExample(), analysisZoneExample()]
  }
];

/**
 * Builds the onboarding overlay and its reopen button.
 * @returns {{ element: HTMLElement, button: HTMLElement, open: (step?: number) => void, close: () => void, destroy: () => void }}
 */
export function createOnboarding() {
  const titleId = 'onboarding-title';
  const title = html`<span id=${titleId}></span>`;
  const content = html`<div class="onboarding-content"></div>`;
  const counter = html`<span class="onboarding-counter"></span>`;
  const skipBtn = html`<button type="button" class="onboarding-btn onboarding-btn--text">Salta</button>`;
  const prevBtn = html`<button type="button" class="onboarding-btn onboarding-btn--outline">Anterior</button>`;
  const nextBtn = html`<button type="button" class="onboarding-btn onboarding-btn--primary">Següent</button>`;

  const dialog = html`<div class="card onboarding" role="dialog" aria-modal="true" aria-labelledby=${titleId}>
    <div class="onboarding-kicker">${title}</div>
    ${content}
    <div class="onboarding-footer">
      ${counter}
      <div class="onboarding-actions">${skipBtn}${prevBtn}${nextBtn}</div>
    </div>
  </div>`;

  const element = html`<div class="onboarding-backdrop" hidden>${dialog}</div>`;

  let step = 0;
  let returnFocus = null;

  function render() {
    const s = STEPS[step];
    title.textContent = s.title;
    content.replaceChildren(
      s.body(),
      html`<div class="onboarding-examples">${s.examples()}</div>`
    );
    counter.textContent = `${step + 1} / ${STEPS.length}`;
    prevBtn.disabled = step === 0;
    nextBtn.textContent = step === STEPS.length - 1 ? 'Comença' : 'Següent';
    content.scrollTop = 0;
  }

  function open(startStep = 0) {
    step = startStep;
    render();
    returnFocus = document.activeElement;
    element.hidden = false;
    document.addEventListener('keydown', onKeydown, true);
    nextBtn.focus();
  }

  function close() {
    if (element.hidden) return;
    element.hidden = true;
    markSeen();
    document.removeEventListener('keydown', onKeydown, true);
    if (returnFocus && returnFocus.isConnected) returnFocus.focus();
    returnFocus = null;
  }

  function onKeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      // Keep focus inside the card
      const focusable = [...dialog.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')]
        .filter((el) => !el.disabled);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const inside = dialog.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  skipBtn.addEventListener('click', close);
  prevBtn.addEventListener('click', () => {
    if (step > 0) {
      step--;
      render();
      nextBtn.focus();
    }
  });
  nextBtn.addEventListener('click', () => {
    if (step < STEPS.length - 1) {
      step++;
      render();
      nextBtn.focus();
    } else {
      close();
    }
  });

  const button = html`<button type="button" class="onboarding-open" aria-label="Com funciona l'eina" title="Com funciona l'eina">
    <svg width="16" height="16" viewBox="0 0 60 60" aria-hidden="true"><path d=${INFO_PATH} fill="currentColor" /></svg>
  </button>`;
  button.addEventListener('click', () => open(0));

  // Cell re-run (dev hot reload): drop the listener without marking the card as seen
  function destroy() {
    document.removeEventListener('keydown', onKeydown, true);
  }

  return { element, button, open, close, destroy };
}
