---
toc: false
sidebar: false
---

<style>

.home {
  position: relative;
  --accent: #df2d5f;
  --title-color: #313539;
  --text-color: #58595a;
  max-width: 1180px;
  margin: 0 auto;
  font-family: var(--sans-serif);
  color: var(--text-color);
}

.home h1 {
  max-width: 640px;
  margin: 4rem 0 0;
  font-size: clamp(48px, 14vw, 90px);
  font-weight: 900;
  line-height: 1;
  color: var(--title-color);
}

.home h2 {
  max-width: none;
  margin: 90px 0 14px;
  font-size: 40px;
  font-weight: bold;
  line-height: normal;
  color: var(--text-color);
}

.home p {
  max-width: 778px;
  margin: 0;
  font-size: 18px;
  line-height: 1.7;
}

.home .home-intro {
  margin: 1.5rem 0 1rem;
}

.accent {
  color: var(--accent);
}

.home-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2rem;
}

.home a.home-link {
  flex-shrink: 0;
  font-size: 20px;
  font-weight: bold;
  color: var(--accent);
  text-decoration: none;
}

.home a.home-link:hover {
  text-decoration: underline;
}

.home a.home-card {
  display: flex;
  flex-direction: column;
  gap: 20px;
  margin-top: 50px;
  padding-bottom: 15px;
  overflow: hidden;
  background: white;
  border-radius: 20px;
  box-shadow: 0 2px 16px rgba(0, 0, 0, 0.1);
  color: var(--text-color);
  text-decoration: none;
}

.home-card img {
  display: block;
  width: 100%;
  height: 373px;
  object-fit: cover;
}

.home-card-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0 10px;
}

.home .home-card-title {
  max-width: none;
  font-family: var(--sans-serif);
  font-size: 20px;
  font-weight: bold;
  line-height: normal;
  color: var(--accent);
}

.home .home-card-body p:not(.home-card-title) {
  max-width: none;
}

.home-card:hover .home-card-title {
  text-decoration: underline;
}

.home-footer {
  margin-top: 4rem;
  padding: 30px 0 4rem;
  border-top: 1px solid rgba(223, 45, 95, 0.3);
}

.home-footer p {
  font-style: italic;
  font-weight: 300;
}

.home-footer a {
  color: inherit;
  text-decoration: underline;
}

#observablehq-footer {
  display: none;
}

/* Tile decorations (shared rules in decorations.css). Blocks bleed past the 1180px column
   to the viewport edge. */

.home-section {
  position: relative;
}

/* Hero: above the title, flush right; beside it when there's room. */
.home-deco--hero {
  --columns: 6;
  --rows: 2;
  margin: 1rem calc(50% - 50vw) 0 auto;
}

.home .home-deco--hero + h1 {
  margin-top: 1.5rem;
}

@media (min-width: 920px) {
  .home-deco--hero {
    position: absolute;
    top: 0;
    right: calc(50% - 50vw);
    width: min(var(--columns) * var(--tile-size), 50% + 50vw - 640px - 24px); /* 640px: the title */
    margin: 0;
  }

  .home .home-deco--hero + h1 {
    margin-top: 4rem;
  }
}

/* Eina: a strip above the section; a column in the left gutter when it's wide enough. */
.home-deco--side {
  --columns: 4;
  --rows: 1;
  margin: 60px 0 0 calc(50% - 50vw);
}

.home .home-deco--side + h2 {
  margin-top: 24px;
}

/* Observatori: in the right gutter, level with the bottom of the card. */
.home-deco--observatori {
  --columns: 2;
  --rows: 3;
  display: none;
}

@media (min-width: 1412px) {
  .home-deco--side {
    --columns: 1;
    --rows: 4;
    position: absolute;
    top: 0;
    left: calc(50% - 50vw);
    margin: 0;
  }

  .home .home-deco--side + h2 {
    margin-top: 90px;
  }

  .home-deco--observatori {
    display: block;
    position: absolute;
    bottom: 0;
    right: calc(50% - 50vw);
    width: min(var(--columns) * var(--tile-size), 50vw - 50% - 16px);
  }
}

/* Bottom: in flow, flush left, sitting on the footer rule. */
.home-deco--bottom {
  --columns: 5;
  --rows: 2;
  margin: 60px 0 0 calc(50% - 50vw);
}

.home .home-deco--bottom + .home-footer {
  margin-top: 24px;
}

@media (max-width: 640px) {
  .home h1 {
    margin-top: 2rem;
  }

  .home h2 {
    margin-top: 60px;
    font-size: 32px;
  }

  .home-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 1rem;
  }

  .home-card img {
    height: 220px;
  }
}

</style>

```js
import {mountDecoration} from './components/decorations.js';
```

```js
for (const [id, anchor] of [
  ['hero', 'top-right'],
  ['side', 'top-left'],
  ['observatori', 'bottom-right'],
  ['bottom', 'bottom-left']
]) {
  mountDecoration(document.getElementById(`deco-${id}`), {seed: id, anchor}, invalidation);
}
```

<div class="home">
  <div class="deco home-deco--hero" id="deco-hero" aria-hidden="true"></div>
  <h1>Eficiència <span class="accent">energètica</span> dels habitatges a Catalunya</h1>
  <p class="home-intro">Quines zones necessiten amb més urgència una renovació energètica? Descobreix-ho amb una eina pensada per prendre decisions que redueixin les emissions dels habitatges.</p>
  <a class="home-link" href="/projecte.html">Per què aquest projecte? →</a>

  <div class="home-section">
    <div class="deco home-deco--side" id="deco-side" aria-hidden="true"></div>
    <h2>Eina de presa de decisions</h2>
  </div>

  <a class="home-card" href="/eina.html">
    <img src="/images/landingMap.png" alt="Previsualització de l'eina de presa de decisions">
    <div class="home-card-body">
      <p class="home-card-title">Explora el mapa</p>
      <p>Identifica on cal actuar primer per reduir les emissions dels habitatges.</p>
    </div>
  </a>

  <div class="home-section">
    <div class="deco home-deco--observatori" id="deco-observatori" aria-hidden="true"></div>
    <h2>Observatori</h2>
    <a class="home-card" href="/observatori.html">
      <img src="/images/landingDashboard.png" alt="Previsualització de l'observatori">
      <div class="home-card-body">
        <p class="home-card-title">Què diuen els certificats dels nostres edificis?</p>
        <p>Descobreix com es reparteixen les qualificacions i com hi influeixen l'antiguitat de l'edifici i el clima. Després, explora les dades filtrant per territori, ús, motiu o data.</p>
      </div>
    </a>
  </div>

  <h2>Metodologia</h2>
  <div class="home-row">
    <p>D'on surten les dades, com les netegem perquè cada immoble hi compti una sola vegada i com calculem els indicadors i els colors del mapa.</p>
    <a class="home-link" href="/metodologia.html">Llegeix la metodologia →</a>
  </div>

  <div class="deco home-deco--bottom" id="deco-bottom" aria-hidden="true"></div>

  <div class="home-footer">
    <p>Si teniu dubtes, voleu col·laborar d'una altra manera, o la vostra empresa o organització vol patrocinar la iniciativa, poseu-vos en contacte amb <a href="mailto:media@fundaciovit.org">media@fundaciovit.org</a>.</p>
  </div>
</div>
