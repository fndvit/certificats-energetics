---
title: Observatori
toc: false
style: ./dashboard.css
---

```js
import * as vgplot from "npm:@uwdata/vgplot";
import {fmt, dec, pct, dataCa} from "./components/format.js";
import {qualificationBars, buildingCodeColumns, climateBeeswarm} from "./components/observatoriCharts.js";
import {buildingTypeName} from "./components/buildingTypes.js";
import {populationRange} from "./components/populationRange.js";
import {filterBars, letterBars, timeline, totals, placeFilters} from "./components/observatoriExplorer.js";

const stats = await FileAttachment("./data/dedup_stats.json").json();
const labels = await FileAttachment("./data/labels.json").json();
```

```js
const db = await DuckDBClient.of({
  certificats: FileAttachment("./data/certificats.parquet"),
  municipis: FileAttachment("./data/municipis.parquet")
});
```

```js
// Figures for the text and the static charts. Category codes can change between data
// updates, so they're looked up by label.
const codeOf = (column, label) => Number(Object.keys(labels[column]).find((k) => labels[column][k] === label));
const PIS = codeOf("us_edifici", "Habitatge individual en bloc d'habitatges");
const CASA = codeOf("us_edifici", "Habitatge unifamiliar");
// Oldest first
const NORMATIVES = ["Abans de 1979", "NBE-CT-79", "NRE-AT-87", "CTE 2006", "CTE 2013"];

const rows = async (query) => Array.from(await db.query(query), (d) => ({...d}));

const energia = await rows(`SELECT qual_energia AS qual, count(*) AS n FROM certificats WHERE qual_energia IS NOT NULL GROUP BY 1 ORDER BY 1`);
const emissions = await rows(`SELECT qual_emissions AS qual, count(*) AS n FROM certificats WHERE qual_emissions IS NOT NULL GROUP BY 1 ORDER BY 1`);

// Homes only: average of all of them, and of flats and houses apart
const perNormativa = (await rows(`
  SELECT normativa, avg(emissions_de_co2) AS emissions, count(emissions_de_co2) AS n,
    avg(emissions_de_co2) FILTER (WHERE us_edifici = ${PIS}) AS pisos,
    avg(emissions_de_co2) FILTER (WHERE us_edifici = ${CASA}) AS cases
  FROM certificats WHERE us_edifici IN (${PIS}, ${CASA}) GROUP BY 1`))
  .map((d) => ({...d, normativa: labels.normativa[d.normativa]}))
  .filter((d) => NORMATIVES.includes(d.normativa));

const zones = await rows(`
  SELECT zona_climatica AS zona, avg(emissions_de_co2) AS emissions, avg(qual_energia) AS qual,
    count(*) AS n, count(DISTINCT codi_poblacio) AS municipis
  FROM certificats WHERE zona_climatica IS NOT NULL GROUP BY 1 ORDER BY 1`);

const municipisClima = await rows(`
  SELECT c.zona_climatica AS zona, c.codi_poblacio AS codi, any_value(c.poblacio) AS nom, m.poblacio AS poblacio,
    count(*) AS n, avg(c.emissions_de_co2) AS emissions, sum(c.emissions_de_co2 * c.metres_cadastre) AS total
  FROM certificats c JOIN municipis m ON c.codi_poblacio = m.codi
  WHERE c.zona_climatica IS NOT NULL
  GROUP BY 1, 2, m.poblacio`);

document.querySelector(".carregant")?.remove();
```

```js
const suma = (dades, [de, a]) => d3.sum(dades.filter((d) => d.qual >= de && d.qual <= a), (d) => d.n);
const quota = (dades, rang) => pct(suma(dades, rang), d3.sum(dades, (d) => d.n));
const maxQuota = d3.max([energia, emissions], (dades) => 100 * d3.max(dades, (d) => d.n) / d3.sum(dades, (d) => d.n));

const normativa = Object.fromEntries(perNormativa.map((d) => [d.normativa, d]));
const zona = Object.fromEntries(zones.map((d) => [d.zona, d]));
const totalZones = d3.sum(zones, (d) => d.n);
```

```js
import {mountDecoration} from "./components/decorations.js";

mountDecoration(document.getElementById("deco-titol"), {seed: "observatori-titol", anchor: "top-right"}, invalidation);
mountDecoration(document.getElementById("deco-final"), {seed: "observatori-final", anchor: "top-right"}, invalidation);
```

<div class="deco deco--right" id="deco-titol" style="--columns: 5; --rows: 2" aria-hidden="true"></div>

# Observatori

Aquest observatori presenta les dades de <strong class="variable">${fmt(stats.per_property)}</strong> certificats energètics, actualitzades el <strong class="variable">${dataCa(stats.run_date)}</strong>, d'edificis i habitatges de Catalunya, que ja recull l'actual [Observatori de la Certificació d'Eficiència Energètica d'Edificis](https://icaen.gencat.cat/ca/lenergia/usos-de-lenergia/antic/page/observatoris-del-parc-dedificis-de-catalunya/observatori-de-la-certificacio-deficiencia-energetica-dedificis) de l'Institut Català de l'Energia (ICAEN). Les hem reorganitzat i visualitzat d'una altra manera per ajudar a entendre com és el parc d'edificis català: quanta energia consumeix, quant contamina i on hi ha més marge de millora.

Cada immoble hi compta una sola vegada, amb el seu certificat vàlid més recent. No és un cens de tots els edificis, sinó dels que han necessitat un certificat, sobretot per vendre's o llogar-se.

<p class="carregant" role="status">S'estan carregant les dades de tots els immobles. Pot trigar uns segons…</p>

## Vuit de cada deu immobles tenen una <span class="lletra-e">E</span>, una <span class="lletra-f">F</span> o una <span class="lletra-g">G</span>

Cada certificat porta dues lletres, de la A (la millor) a la G (la pitjor): una pel consum d'energia i una altra per les emissions de CO₂. En energia, el <strong class="variable">${quota(energia, [5, 7])}</strong> dels immobles tenen una de les tres pitjors lletres, i només el <strong class="variable">${quota(energia, [1, 3])}</strong>, una de les tres millors. En emissions, les tres pitjors sumen el <strong class="variable">${quota(emissions, [5, 7])}</strong>. La lletra E és, de molt, la més habitual en totes dues qualificacions. Això vol dir que el parc d'edificis català té un gran marge de millora.

<figure class="observatori-figure">
  <div class="observatori-parella">
    <div class="card">
      <h3>Qualificació d'energia</h3>
      ${resize((width) => qualificationBars(energia, {label: "Qualificació d'energia", max: maxQuota, width}))}
    </div>
    <div class="card">
      <h3>Qualificació d'emissions</h3>
      ${resize((width) => qualificationBars(emissions, {label: "Qualificació d'emissions", max: maxQuota, width}))}
    </div>
  </div>
  <figcaption>Percentatge d'immobles amb cada lletra. No s'hi compten els ${fmt(stats.missing_qual_emissions)} immobles que no tenen qualificació d'emissions.</figcaption>
</figure>

## Els edificis nous emeten menys

Els habitatges construïts abans del 1979, quan es va aprovar la primera norma estatal sobre les condicions tèrmiques dels edificis, emeten de mitjana <strong class="variable">${dec(normativa["Abans de 1979"].emissions, 0)}</strong> kg de CO₂ per metre quadrat l'any. Els que s'han fet amb el Codi Tècnic de l'Edificació (CTE) del 2013 n'emeten <strong class="variable">${dec(normativa["CTE 2013"].emissions, 0)}</strong>.

El canvi no és gradual. Amb les dues primeres normes, les del 1979 i el 1987, les emissions baixen poc. El salt arriba amb el CTE, que va fer més estrictes les exigències d'estalvi d'energia.

<figure class="observatori-figure">
  <div class="card">
    <h3>Emissions mitjanes dels habitatges, segons la normativa amb què es van construir (kg CO₂/m² l'any)</h3>
    ${resize((width) => buildingCodeColumns(perNormativa, {order: NORMATIVES, highlight: ["CTE 2006", "CTE 2013"], width}))}
  </div>
  <figcaption>En rosa, els habitatges fets amb el CTE. NBE-CT-79 és la norma estatal del 1979 i NRE-AT-87, la catalana del 1987. No hi surt la categoria «Altres», que agrupa les normatives menys freqüents i els certificats sense aquesta dada.</figcaption>
</figure>

## El clima també compta

La normativa divideix el territori en zones climàtiques: la lletra indica com és de fred l'hivern (de la B, més suau, a la E, més fred) i el número, com és de calorós l'estiu. El <strong class="variable">${pct(zona.C2.n, totalZones)}</strong> dels immobles certificats són a la zona C2, que inclou Barcelona i bona part de la costa.

Els immobles de la zona més freda, la E1, emeten de mitjana un <strong class="variable">${pct(zona.E1.emissions - zona.B3.emissions, zona.B3.emissions)}</strong> més per metre quadrat que els de la més suau, la B3, que només té ${zona.B3.municipis} municipis, entre els quals Tarragona, Tortosa i Amposta. Això no vol dir que tinguin pitjors lletres: [el càlcul de la qualificació té en compte la zona climàtica](https://www.miteco.gob.es/ca/energia/eficiencia/certificacion-energetica/real-decreto-390-2021.html). Si convertim les lletres d'energia en números (A = 1 … G = 7), la mitjana de la zona E1 és <strong class="variable">${dec(zona.E1.qual)}</strong> i la de la B3, <strong class="variable">${dec(zona.B3.qual)}</strong>.

Per comparar municipis amb justícia cal comparar-los amb la seva pròpia zona climàtica. Els que queden clarament a la dreta de la mitjana de la seva zona tenen edificis que contaminen més del que caldria esperar pel clima, i són candidats a prioritzar en polítiques de rehabilitació.

```js
const poblacioInput = populationRange(d3.extent(municipisClima, (d) => d.poblacio), {label: "Municipis", from: 2000});
const poblacioInterval = Generators.input(poblacioInput);
```

```js
const zoneImages = {
  B3: await FileAttachment("./images/zones-climatiques/b3.png").url(),
  C2: await FileAttachment("./images/zones-climatiques/c2.png").url(),
  C3: await FileAttachment("./images/zones-climatiques/c3.png").url(),
  D1: await FileAttachment("./images/zones-climatiques/d1.png").url(),
  D2: await FileAttachment("./images/zones-climatiques/d2.png").url(),
  D3: await FileAttachment("./images/zones-climatiques/d3.png").url(),
  E1: await FileAttachment("./images/zones-climatiques/e1.png").url()
};
const climaColorDomain = d3.extent(municipisClima, (d) => d.emissions);
```

```js
const municipisVisibles = municipisClima.filter((d) => d.poblacio >= poblacioInterval[0] && d.poblacio <= poblacioInterval[1]);
```

<figure class="observatori-figure">
  <div class="card">
    <h3>Emissions mitjanes dels immobles de cada municipi, per zona climàtica</h3>
    ${poblacioInput}
    <div class="llegenda">
      <span><i style="background:#F89988"></i>Un municipi. Com més gran, més emissions totals</span>
      <span><svg width="34" height="12" aria-hidden="true"><line x1="0" x2="26" y1="6" y2="6" stroke="#758292" stroke-width="2" stroke-opacity="0.5"/><circle cx="28" cy="6" r="4" fill="#fff" stroke="#750000" stroke-width="1.5"/></svg>Mitjana de la zona, amb els municipis que es mostren</span>
    </div>
    ${municipisVisibles.length
      ? resize((width) => climateBeeswarm(municipisVisibles, {zones, images: zoneImages, colorDomain: climaColorDomain, width}))
      : html`<div class="poblacio-buit">No hi ha cap municipi amb aquesta població. Amplia l'interval per veure'n.</div>`}
  </div>
  <figcaption>${municipisVisibles.length === 1 ? "Es mostra 1 municipi" : `Es mostren ${fmt(municipisVisibles.length)} municipis`}. L'eix i la mida dels cercles s'adapten als municipis que es mostren. Els municipis petits poden tenir valors extrems perquè hi ha pocs immobles certificats.</figcaption>
</figure>

## Observatori interactiu

Clica una barra per filtrar per aquella categoria, o més d'una amb la tecla Ctrl (⌘ al Mac). A la línia temporal, arrossega per triar un període. Tots els gràfics s'actualitzen alhora.

- **Qualificacions.** La majoria d'immobles tenen una E, i les A i B són minoritàries. Filtra per territori per veure si una zona està per sobre o per sota de la tendència general.
- **Ús de l'edifici.** La gran majoria són pisos en blocs d'habitatges.
- **Motiu del certificat.** Sobretot vendre o llogar, quan és obligatori. Per tant, les dades mostren sobretot els habitatges que han passat pel mercat.
- **Normativa de construcció.** La majoria són anteriors al 1979, quan encara no hi havia normativa d'aïllament tèrmic. Això explica bona part de les baixes qualificacions.
- **Evolució temporal.** Des del 2017 es fan uns 10.000 certificats al mes, amb una caiguda clara el 2020, durant la pandèmia.

```js
// Table behind the explorer, and a view for the emissions letters without the properties that have none
await db.query(`
  CREATE OR REPLACE TABLE explorador AS
  SELECT emissions_de_co2::DOUBLE AS emissions, qual_energia::INT AS qual_energia,
    qual_emissions::INT AS qual_emissions, poblacio, codi_poblacio, comarca, provincia,
    data_entrada, us_edifici, normativa, motiu
  FROM certificats`);
await db.query(`CREATE OR REPLACE VIEW explorador_emissions AS SELECT * FROM explorador WHERE qual_emissions IS NOT NULL`);
const llocs = await rows(`SELECT DISTINCT provincia, comarca, poblacio, codi_poblacio AS codi FROM explorador WHERE poblacio IS NOT NULL`);
const coordinator = new vgplot.Coordinator();
coordinator.databaseConnector(vgplot.wasmConnector({duckdb: db._db}));
const vg = vgplot.createAPIContext({coordinator});

const nom = (column) => (d) => (column === "us_edifici" ? buildingTypeName(labels.us_edifici, d) : labels[column][d]) ?? "Sense dada";
const perFrequencia = async (column) => (await rows(`SELECT ${column} AS codi FROM explorador GROUP BY 1 ORDER BY count(*) DESC`)).map((d) => d.codi);

const sel = Object.fromEntries(
  ["provincia", "comarca", "municipi", "us", "motiu", "normativa", "emissions", "energia"].map((k) => [k, vg.Selection.single()])
);
sel.data = vg.Selection.intersect();
const filterBy = vg.Selection.intersect({include: Object.values(sel), cross: true});

const llocsInput = placeFilters(llocs, sel);
const reset = html`<button type="button" class="explorer-reset">Treu els filtres</button>`;
reset.onclick = () => {
  llocsInput.reset();
  for (const s of [sel.us, sel.motiu, sel.normativa, sel.emissions, sel.energia, sel.data]) s.reset();
};

const ordreUs = await perFrequencia("us_edifici");
const ordreMotiu = await perFrequencia("motiu");
const ordreNormativa = [...NORMATIVES, "Altres"].map((d) => codeOf("normativa", d)).filter((d) => !Number.isNaN(d));
```

<div class="explorer">
  <div class="card explorer-filters">
    ${totals(vg, {coordinator, filterBy, total: stats.per_property})}
    ${llocsInput}
    ${reset}
  </div>
  <div class="card">
    <h3>Qualificació d'energia</h3>
    ${letterBars(vg, {column: "qual_energia", as: sel.energia, filterBy})}
  </div>
  <div class="card">
    <h3>Qualificació d'emissions</h3>
    ${letterBars(vg, {table: "explorador_emissions", column: "qual_emissions", as: sel.emissions, filterBy})}
  </div>
  <div class="card">
    <h3>Ús de l'edifici</h3>
    ${filterBars(vg, {column: "us_edifici", as: sel.us, filterBy, domain: ordreUs, label: nom("us_edifici"), marginLeft: 124})}
  </div>
  <div class="card">
    <h3>Motiu del certificat</h3>
    ${filterBars(vg, {column: "motiu", as: sel.motiu, filterBy, domain: ordreMotiu, label: nom("motiu"), marginLeft: 146})}
  </div>
  <div class="card explorer-last">
    <h3>Normativa de construcció</h3>
    ${filterBars(vg, {column: "normativa", as: sel.normativa, filterBy, domain: ordreNormativa, label: nom("normativa"), marginLeft: 104})}
  </div>
  <div class="card explorer-wide">
    <h3>Immobles segons el mes del certificat</h3>
    ${timeline(vg, {as: sel.data, filterBy})}
  </div>
</div>
<p class="explorer-nota">En total, ${fmt(stats.missing_qual_emissions)} immobles no tenen qualificació d'emissions. No apareixen en el gràfic de qualificació d'emissions, però sí en els altres.</p>

<div class="deco deco--right" id="deco-final" style="--columns: 4; --rows: 2; margin-top: 4rem" aria-hidden="true"></div>

## Continua explorant

A l'[eina de decisions](/eina.html) pots veure aquestes dades sobre el mapa, per comarca, municipi o secció censal, i creuar-les amb la renda. A la [metodologia](/metodologia.html) expliquem d'on surten i com les tractem.
