/** Names for `us_edifici` short enough for chart labels and lists. Others are shown as they are. */
const SHORT_NAMES = {
  "Habitatge individual en bloc d'habitatges": 'Pis',
  'Habitatge unifamiliar': 'Casa unifamiliar',
  "Bloc d'habitatges plurifamiliar": 'Bloc plurifamiliar'
};

/**
 * @param {Object<string, string>} labels - `us_edifici` from labels.json
 * @param {number|null|undefined} code
 * @returns {string|null} null if the code is missing or unknown
 */
export function buildingTypeName(labels, code) {
  const label = code == null ? null : labels[code];
  return label ? (SHORT_NAMES[label] ?? label) : null;
}
