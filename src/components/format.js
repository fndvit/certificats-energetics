/** Catalan number and date formatting, shared by the text pages. */

export const fmt = (n) => (n ?? 0).toLocaleString('ca-ES');

export const dec = (n, digits = 1) =>
  (n ?? 0).toLocaleString('ca-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Share of `n` over `d`, e.g. "81,8 %". */
export const pct = (n, d) =>
  d ? `${((100 * n) / d).toLocaleString('ca-ES', { maximumFractionDigits: 1 })} %` : '—';

/** "21 de desembre del 2026" */
export const dataCa = (iso) =>
  new Date(iso).toLocaleDateString('ca-ES', { day: 'numeric', month: 'long', year: 'numeric' });

/** Moves a trailing article to the front: "Hospitalet de Llobregat, l'" → "l'Hospitalet de Llobregat". */
export function nomMunicipi(name) {
  const match = /^(.*), (l'|el|la|els|les|es|sa)$/i.exec(name ?? '');
  if (!match) return name ?? '';
  const [, base, article] = match;
  return article.endsWith("'") ? `${article}${base}` : `${article} ${base}`;
}
