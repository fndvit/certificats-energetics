# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

An **Observable Framework** project visualizing energy certificate data for Catalonia. The application displays interactive maps with two modes:
- **Choropleth mode**: Aggregated emissions indicators by census section, municipality, or region, filtered by socioeconomic data
- **Cluster/Points mode**: Individual certificate points clustered by energy or emissions qualification

## Commands

```bash
npm install        # Install dependencies
npm run dev        # Start dev server (http://localhost:3000)
npm run build      # Build static site to ./dist
npm run deploy     # Deploy to Observable
```

## Architecture

### Data Flow

1. **Raw data** in `src/data/` (generated weekly by `.github/workflows/data-processing.yml`):
   - `certificats-points.parquet` — Individual certificates with coordinates, qualifications, `MUNDISSEC` (used to find the properties inside a clicked feature) and `us_edifici` (building type, a code of `labels.json`, shown in the window that opens when clicking a point)
   - Aggregated JSON by level: `seccen_aggregates.json` (census sections), `mun_aggregates.json` (municipalities), `com_aggregates.json` (regions)
   - Aggregates and points are **deduplicated per property** (latest valid certificate, `assign_property_key` / `keep_latest_per_property` in `scripts/data_processing.py`), so the choropleth and the cluster map count the same entries. Rules are documented in `assign_property_key` and explained in plain language in `src/metodologia.md`; each run's counts go to `dedup_stats.json`, which that page loads.
   - Census sections (`MUNDISSEC`) come from a spatial join of the API's `latitud`/`longitud`. The API's `utm_x`/`utm_y` are only cross-checked: the portal published them without their decimal point in December 2026, which emptied that week's data.
   - **Guards against bad source data**: every cleaning step that drops rows goes through `_drop_rows`, which fails the run above a set share (`MAX_DROP_*` in `scripts/data_processing.py`). Then `scripts/validate_data.py` compares the new `src/data/` with the `data-last-good` tag and fails if counts, feature coverage or columns fall. A failed run commits nothing and uploads its data and log as a workflow artifact. For a deliberate large drop (such as new dedup rules), run the workflow by hand with `allow_shrink`.
   - The `data-last-good` tag moves to each data commit that passed validation. Restore with `git checkout data-last-good -- src/data`.

2. **Components** in `src/components/`:
   - `map/mapBase.js` — `MapBase` class: initializes Mapbox GL map instance
   - `map/mapManager.js` — `MapManager`: orchestrates choropleth and cluster layers, exposes unified API
   - `map/choroplethLayer.js` — `ChoroplethLayer`: fills/borders at three zoom levels, income opacity filtering
   - `map/clusterLayer.js` — `ClusterLayer`: GeoJSON point clustering, analysis zone stats
   - `map/meta.js` — Layer/source definitions and `sourceLayerIds` for the three Mapbox tilesets
   - `dataProcessing.js` — `getEmissionsIndicatorData`, `getIncomeIndicatorData`, `getEmissionsData`
   - `mapHelpers.js` — `getHoveredInfo`, `getRegionCardData`, `getTickColor`, etc.
   - `indicatorsMeta.js` — `emissionsIndicatorsMeta` (qualifications first; `[0]` is the default), `socEcIndicatorsMeta`; each buildings indicator has a `histogram` entry naming its per-property source
   - `featureHistogram.js` — `buildFeatureIndex` (lazy, feature id → point rows per level), `featureValues`, `featureHistogram` (A–G counts for qualifications, adaptive p1–p99 bins for emissions) for the region card
   - `observatoriCharts.js` — Static charts of the Observatory; `observatoriExplorer.js` — its explorer (filter bars, timeline, totals, place filters)
   - `buildingTypes.js` — short names for `us_edifici`; `populationRange.js` — two-handle population slider of the Observatory
   - `decorations.js` — `mountDecoration`: draws tile decorations (`@vit-foundation/gen-tilesets`) from `src/decorations/tileset-ce.zip`. It fills its host's CSS box with whole tiles. To add one: a `<div class="deco">` with `--columns` and `--rows` (up to 6 each), plus `deco--right` to sit beside the text column, and a `mountDecoration` call with its own `seed`
   - `format.js` — Catalan number/date formatting shared by the text pages
   - `colors.js` — `qualifColorScheme`, `emissionsColorScheme`
   - `sliderState.js` — Singleton preserving slider percentile range across level changes

3. **Pages** in `src/`:
   - `index.md` — Landing page
   - `codi.md` — Project development info (placeholder)
   - `metodologia.md` — Methodology: how the data is treated from download to map, for a general audience
   - `projecte.md` — Why the project exists, its origin and what the tool is for
   - `observatori.md` — Observatory: a guided story (qualifications, building code, climate zone) followed by a cross-filtered explorer (Mosaic vgplot over DuckDB on `certificats.parquet`). Styled by `dashboard.css`. All figures in the text are computed from the data; section titles that state a finding are fixed text
   - `eina.md` — Decision tool (main interactive page)

4. **Styles**: `site.css` is the global stylesheet: titles and interface in sans (Neue Haas Grotesk), running text in serif (Merriweather), pink accent. The fonts come from the Typekit kit linked in `observablehq.config.js`. `dashboard.css` imports it; `eina.css` doesn't, and is sans throughout. Both import `range-slider.css`. `decorations.css` (imported by `site.css`) sizes and places the tile decorations.

### Map Architecture

The map is composed of three classes:

```
MapManager
├── MapBase          (Mapbox GL instance, access token in mapBase.js:12)
├── ChoroplethLayer  (choropleth fills, hover, click, income opacity)
└── ClusterLayer     (GeoJSON points/clusters, viewport stats)
```

`MapManager.create(container, datasets, pointsData)` is the entry point from `eina.md`.

**Two map modes** (toggled via `map.setMode('choropleth' | 'cluster')`):
- `choropleth` — shows `ChoroplethLayer`, hides `ClusterLayer`
- `cluster` — shows `ClusterLayer`, hides `ChoroplethLayer`

### ChoroplethLayer

- **Three geographic levels**: census sections (seccen), municipalities (mun), regions (com)
- **Zoom-based layer switching**: thresholds in `ChoroplethLayer.SourceLayerZooms`, dynamically adjusted by `updateLayerVisibilityAndZoom()` based on which income indicators have data at each level
- **Income opacity filtering**: features whose income value falls outside the slider range get `visible: false` feature state → `fill-opacity: 0`. Optimized: viewport-only updates for census sections, full update for mun/com
- **Feature states used**: `hover`, `clicked`, `visible`
- **Custom events dispatched**: `map-loaded`, `zoom-level-changed`, `polygon-change`, `polygon-click`
- **O(1) hover performance**: `eina.md` builds `datasetLookup`, `incomeLookup`, `emissionsLookup` Maps for fast tooltip data access

### ClusterLayer

- Source: `certificats-points.parquet` loaded as GeoJSON in `eina.md`, passed to `ClusterLayer`
- Cluster properties aggregated: `sum_qual_energia`, `sum_qual_emissions`, `sum_emissions_de_co2`, `sum_metres_cadastre`
- Two render layers per geometry type (clusters/points), split above/below roads via zoom interpolation on `circle-opacity` at `ZOOM_THRESHOLD = 11`
- **Analysis zone**: a pixel rectangle (set by `map.setClusterAnalysisRect()`) defines the area for viewport stats, shown as a CSS overlay (`cluster-analysis-zone` div) with `box-shadow` to dim outside the zone
- **Viewport stats**: `_computeAndDispatchStats()` fires `cluster-viewport-stats` on pan/zoom/rect change
- **Custom events dispatched**: `cluster-click`, `cluster-viewport-stats`

### Layer Definitions (`map/meta.js`)

Three Mapbox vector tile sources (seccen, municipis, comarques). Fill layers use:
```js
'fill-opacity': ['case', ['boolean', ['feature-state', 'visible'], true], 1, 0]
```
Border layers use `line-width` driven by `hover` and `clicked` feature states.

### Observable Framework Specifics

- **Reactive cells**: code blocks in `.md` files are reactive — they re-run when dependencies change
- **Mutables**: `Mutable()` for values changed by DOM events (e.g., `currentDatasetIndex`, `hoveredPolygonId`, `mapMode`)
- **Custom events**: bridge between Mapbox (imperative) and Observable (reactive) — map fires DOM events, Observable cells listen and update Mutables
- **FileAttachment**: `FileAttachment('./data/file.json').json()` for data loading

## Working with the Map

- Map style: `mapbox://styles/fndvit/clvnpq95k01jg01qz1px52jzf`
- Access token: `src/components/map/mapBase.js:12`
- Three Mapbox vector tile sources defined in `map/meta.js`, each with a `promoteId` for feature state

## Notes

- The project is in **Catalan** — file names, labels, and data use Catalan terminology
- ES modules throughout (`type: "module"` in package.json)
- Requires Node.js >= 18
- Use `npm:` prefix for npm imports in component files: `import * as d3 from 'npm:d3'`
