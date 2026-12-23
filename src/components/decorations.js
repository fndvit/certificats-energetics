/**
 * Tile decorations: small blocks of the site's tile style (@vit-foundation/gen-tilesets).
 *
 * The style is the editor's export zip, unchanged. Framework only publishes files a page names
 * literally, so the tiles are read from the zip on demand instead of from a `tiles/` folder.
 * To update the design, replace `src/decorations/tileset-ce.zip` with a new export.
 */
import {FileAttachment} from 'observablehq:stdlib';
import {loadTilesetFile} from '@vit-foundation/gen-tilesets';
import {TileDecorationRenderer} from '@vit-foundation/gen-tilesets/render';

const zip = await FileAttachment('../decorations/tileset-ce.zip').zip();

/** The decoration style shared by every placement. */
export const style = loadTilesetFile(await zip.file('tileset.json').json());

// Operations flagged `reseedOnLoad` in the style mix this into their seed. The renderer defaults
// it to 0 (same picture every load), so draw it once per page load; module scope keeps it stable
// across re-renders (e.g. on breakpoint changes) within that load.
const loadSalt = crypto.getRandomValues(new Uint32Array(1))[0];

// A zip entry has no MIME type, and a browser won't decode an SVG blob without one.
const TYPES = {svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg'};

// One blob URL per file, shared by every decoration on the page. The provider must keep its
// identity across renderers, so it lives at module level.
const urls = new Map();
const provider = (ref) => {
  const path = ref.meta.src;
  if (!urls.has(path)) {
    const type = TYPES[path.split('.').pop()];
    urls.set(
      path,
      zip
        .file(path)
        .arrayBuffer()
        .then((bytes) => URL.createObjectURL(new Blob([bytes], {type})))
    );
  }
  return urls.get(path).then((src) => ({src}));
};

// Size in tiles of the picture behind every block, and so the most a block can show per side.
const MAX_TILES = 6;

/**
 * Draws a decoration into `host`, destroyed when `invalidation` resolves.
 * The host's CSS box sets the size (see `decorations.css`): it's filled with as many whole
 * tiles as fit, and resizing it adds or removes tiles without changing the others.
 * Pass the `invalidation` of the block that calls this, so a re-run cleans up the old one.
 *
 * @param {HTMLElement} host - Empty element to draw into, with a CSS width and height
 * @param {object} placement
 * @param {string} placement.seed - Different for each block, so they don't look the same
 * @param {'top-left'|'top-right'|'bottom-left'|'bottom-right'} [placement.anchor] - Corner the tiles stay pinned to
 * @param {Promise<void>} invalidation
 */
export function mountDecoration(host, {seed, anchor = 'top-left'}, invalidation) {
  const renderer = new TileDecorationRenderer(host, {
    style,
    rows: 'fill',
    columns: 'fill',
    maxRows: MAX_TILES,
    maxColumns: MAX_TILES,
    anchor,
    options: {provider, seed, loadSalt, onAssetError: (error) => console.warn('Tile decoration', error)}
  });
  invalidation.then(() => renderer.destroy());
}
