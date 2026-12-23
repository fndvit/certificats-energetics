---
title: Metodologia
toc: true
---

```js
import {fmt, pct, dataCa} from "./components/format.js";

const stats = await FileAttachment("./data/dedup_stats.json").json();
```

```js
// Where the downloaded certificates end up: shown, repeated, or discarded in cleaning.
// The three parts add up to stats.raw_certificates.
const recompte = [
  {label: "Immobles que mostrem", n: stats.per_property, color: "#df2d5f"},
  {label: "Certificats repetits del mateix immoble", n: stats.removed_as_recertifications, color: "#a3a3a3"},
  {label: "Descartats: sense ubicació o amb valors d'emissions atípics (anomalies)", n: stats.raw_certificates - stats.certificates_after_cleaning, color: "#dcdcdc"}
];

function recompteFigure(width) {
  const total = stats.raw_certificates;
  const bar = Plot.plot({
    width: Math.min(width, 640),
    height: 22,
    margin: 0,
    x: {axis: null, domain: [0, total]},
    y: {axis: null},
    marks: [Plot.barX(recompte, {x: "n", fill: "color", stroke: "white", strokeWidth: 1})]
  });
  bar.setAttribute("aria-hidden", "true");
  const items = recompte.map((d) => html`<li>
    <span class="recompte-swatch" style="background:${d.color}"></span>
    <span>${d.label}: <strong>${fmt(d.n)}</strong> (${pct(d.n, total)})</span>
  </li>`);
  const description = recompte.map((d) => `${d.label}: ${fmt(d.n)}, ${pct(d.n, total)}`).join("; ");
  return html`<figure class="recompte" role="img" aria-label=${`Dels ${fmt(total)} certificats descarregats. ${description}.`}>
    ${bar}
    <ul class="recompte-llegenda">${items}</ul>
  </figure>`;
}
```

```js
import {getEmissionsIndicatorData} from "./components/dataProcessing.js";
import {emissionsIndicatorsMeta} from "./components/indicatorsMeta.js";

// Example of the map classes: the tool's default indicator, by municipality.
// Same row filter and class computation as the map in eina.md, so they always match.
const classesIndicator = emissionsIndicatorsMeta[0];
const municipis = (await FileAttachment("./data/mun_aggregates.json").json()).filter((d) => d.mean_emissions);
const classes = getEmissionsIndicatorData(classesIndicator, [municipis])[0].bins.map((bin, i) => ({
  x0: bin.x0,
  x1: bin.x1,
  n: bin.length,
  color: classesIndicator.colors[i]
}));

function classesFigure(width) {
  const dec = (v) => v.toLocaleString("ca-ES", {maximumFractionDigits: 2});
  const describe = (d) => `De ${dec(d.x0)} a ${dec(d.x1)}: ${fmt(d.n)} municipis`;
  const plot = Plot.plot({
    width: Math.min(width, 640),
    height: 300,
    marginLeft: 44,
    marginBottom: 40,
    style: {fontSize: "12px"},
    x: {label: `${classesIndicator.name} (1 = A, 7 = G)`, labelAnchor: "center", labelArrow: "none", tickFormat: dec},
    y: {label: "Nombre de municipis", grid: true, ticks: 5, tickFormat: fmt},
    marks: [
      Plot.rect(classes, {x1: "x0", x2: "x1", y1: 0, y2: "n", fill: "color", inset: 0}),
      Plot.ruleY([0]),
      Plot.tip(classes, Plot.pointerX({x: (d) => (d.x0 + d.x1) / 2, y: "n", title: describe}))
    ]
  });
  const caption = "Exemple: les set classes de la qualificació mitjana d'energia per municipi. L'amplada de cada barra indica els valors que inclou la classe, i l'alçada, quants municipis hi ha.";
  plot.setAttribute("role", "img");
  plot.setAttribute("aria-label", `Municipis per classe. ${classes.map(describe).join("; ")}.`);
  return html`<figure class="classes">${plot}<figcaption>${caption}</figcaption></figure>`;
}
```

<style>
.recompte { margin: 1rem 0 1.5rem; max-width: 640px; }
.recompte-llegenda { list-style: none; padding: 0; margin: 0.5rem 0 0; color: var(--theme-foreground-muted); }
.recompte-llegenda li { font: 400 14px/1.5 var(--sans-serif); display: flex; align-items: baseline; gap: 0.5rem; margin: 0.15rem 0; }
.recompte-llegenda strong { color: var(--theme-foreground); font-weight: 600; }
.recompte-swatch { flex: none; width: 10px; height: 10px; border-radius: 2px; transform: translateY(1px); }
.classes { margin: 1rem 0 1.5rem; max-width: 640px; }
.classes figcaption { margin-top: 0.5rem; font-size: 14px; color: var(--theme-foreground-muted); }
#observablehq-main > h2 { margin-top: 2.5rem; margin-bottom: 0.5rem; font-size: 20px; }

/* Tiles at the foot of the index (the framework's table of contents), as wide as it is and
   shown only when it is. Hidden on short windows, where they would cover its links. */
.deco--index {
  --tile-size: 64px;
  --columns: 3;
  --rows: 3;
  display: none;
  position: fixed;
  bottom: 0;
  right: calc(max(0rem, (100% - var(--observablehq-max-width)) / 2) + 1rem);
}
@media (min-width: calc(640px + 5rem + 192px)) and (min-height: 600px) {
  .deco--index { display: block; }
}
@media (min-width: calc(640px + 6rem + 272px)) and (max-width: calc(640px + 7rem + 272px + 191px)) {
  #observablehq-sidebar-toggle:checked ~ #observablehq-center .deco--index,
  #observablehq-sidebar-toggle:indeterminate ~ #observablehq-center .deco--index { display: none; }
}
</style>

```js
import {mountDecoration} from "./components/decorations.js";

mountDecoration(document.getElementById("deco-index"), {seed: "metodologia-index", anchor: "bottom-right"}, invalidation);
```

<div class="deco deco--index" id="deco-index" aria-hidden="true"></div>

# Metodologia

Les dades les proporciona l'[Institut Català d'Energia (ICAEN)](https://icaen.gencat.cat/ca/inici) i estan allotjades al portal de dades obertes de Catalunya, al [registre de certificats d'eficiència energètica d'edificis](https://analisi.transparenciacatalunya.cat/Energia/Certificats-d-efici-ncia-energ-tica-d-edificis/j6ii-t3w2). Cada setmana en descarreguem la versió completa i la tornem a processar. La darrera actualització és del <strong class="variable">${dataCa(stats.run_date)}</strong>, i el certificat més recent que conté és del <strong class="variable">${dataCa(stats.latest_certificate_date)}</strong>. Si una descàrrega arriba incompleta o amb dades estranyes, no la publiquem i l'eina continua amb la darrera versió correcta.

La majoria de certificats es fan per vendre (la meitat) o llogar (un terç) l'immoble. Per tant, el registre no és un cens de tots els edificis, sinó dels que han necessitat un certificat, en aquest cas des de finals de 2016.

Dels <strong class="variable">${fmt(stats.raw_certificates)}</strong> certificats descarregats, en mostrem <strong class="variable">${fmt(stats.per_property)}</strong>, un per immoble. La resta són certificats repetits d'un mateix immoble o registres que no podem fer servir:

```js
recompteFigure(width)
```

## Colors del mapa

Els colors del mapa per zones no corresponen a valors fixos. A cada nivell (municipis, comarques o seccions censals, les petites zones en què es divideixen els municipis per a les estadístiques) agrupem les zones en set classes de valors semblants, amb un mètode de ruptures naturals (*ckmeans*), i cada classe té un color. Per tant, el color diu com és una zona respecte a les altres del mateix nivell: una zona amb el color de la A no té necessàriament una qualificació mitjana A. Les emissions totals, que varien molt d'una zona a l'altra, es classifiquen en escala logarítmica.

```js
classesFigure(width)
```

## On és cada certificat

Situem cada certificat al mapa amb les coordenades que porta el registre. A partir d'aquest punt sabem a quina secció censal, municipi i comarca pertany.

Prop d'un 2 % dels certificats no tenen coordenades i els descartem. També descartem els pocs punts que no cauen dins de cap secció censal.

## Valors atípics d'emissions

Alguns certificats tenen valors d'emissions de CO₂ per metre quadrat atípics (*outliers*), molt allunyats de la resta. Perquè aquestes anomalies no distorsionin les mitjanes i les dades siguin més fàcils de llegir i comparar, descartem el 2,5 % de certificats amb els valors més alts.

<h2 id="deduplicacio-de-certificats">Deduplicació de certificats</h2>

El registre recull certificats, no immobles. Un mateix pis en pot tenir diversos, perquè es torna a certificar quan es ven, es lloga o el certificat caduca. Si els comptéssim tots, els immobles certificats més vegades pesarien més que la resta. Per això totes les vistes de l'eina mostren **una entrada per immoble, amb el seu certificat vàlid més recent**.

Per saber quins certificats són del mateix immoble, partim de la referència cadastral, el codi que el Cadastre assigna a cada immoble. Però algunes referències, sobretot les acabades en `0001`, cobreixen diversos habitatges d'un mateix edifici. En aquests casos separem els certificats per pis i porta, després d'unificar les diferents maneres d'escriure'ls (`1r`, `01` i `1` compten igual). Els certificats d'un edifici sencer es tracten a part dels dels seus pisos. I quan una referència sense pis ni porta té dos certificats el mateix dia, els separem si la superfície és clarament diferent.

Quan no estem segurs que dos certificats són del mateix immoble, els mantenim separats.

En la darrera actualització, la deduplicació treu <strong class="variable">${fmt(stats.removed_as_recertifications)}</strong> certificats (<strong class="variable">${pct(stats.removed_as_recertifications, stats.certificates_after_cleaning)}</strong> dels vàlids). Com que ens quedem el més recent, si un immoble s'ha rehabilitat i s'ha tornat a certificar, en veiem l'estat actual.

## Indicadors per zona

Per a cada secció censal, municipi i comarca calculem:

- **Qualificació mitjana**: convertim les lletres en números (A = 1 … G = 7) i en fem la mitjana. Un 3,4 vol dir entre C i D, no una lletra concreta.
- **Mitjana d'emissions**: la mitjana de les emissions per m² dels immobles de la zona. No es pondera per la superfície: un pis petit pesa igual que un de gran.
- **Emissions totals**: les emissions per m² de cada immoble multiplicades per la seva superfície, sumades per a tota la zona. Depenen tant de l'eficiència dels immobles com de quants n'hi ha de certificats.

Les zones amb pocs immobles certificats (unes quantes desenes de seccions censals i de municipis en tenen menys de 10) poden tenir valors extrems per atzar.

Uns pocs immobles no tenen qualificació d'emissions: es mantenen, però no compten per a la mitjana d'aquesta qualificació i al mapa de punts es veuen en gris. Un cost anual d'energia de 0 € en un immoble que consumeix energia es considera un error i es tracta com a dada absent.

## Renda

Les dades de renda són de l'[Atles de distribució de renda de les llars](https://www.ine.es/dyngs/INEbase/es/operacion.htm?c=Estadistica_C&cid=1254736177088&menu=ultiDatos&idp=1254735976608) de l'Institut Nacional d'Estadística (INE) i corresponen a 2022: la mitjana i la mediana de la renda per unitat de consum, una mesura que té en compte quantes persones viuen a cada llar. N'hi ha per a seccions censals i municipis, però no per a comarques. Unes poques seccions censals amb certificats no tenen dada de renda.
