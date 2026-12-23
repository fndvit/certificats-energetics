---
title: Per què aquest projecte?
toc: false
---

```js
import {mountDecoration} from "./components/decorations.js";

mountDecoration(document.getElementById("deco-titol"), {seed: "projecte-titol", anchor: "top-right"}, invalidation);
mountDecoration(document.getElementById("deco-eina"), {seed: "projecte-eina", anchor: "top-right"}, invalidation);
```

<div class="deco deco--right" id="deco-titol" style="--columns: 5; --rows: 2" aria-hidden="true"></div>

# Per què aquest projecte?

Els edificis són responsables d'una porció significant de l'emissió de gasos d'efecte hivernacle a Catalunya. A la Unió Europea, els edificis consumeixen el 40% de l'energia i generen el 36% de les emissions de gasos d'efecte hivernacle.

Reduir aquest consum i apostar per les energies renovables és clau per contaminar menys i dependre menys de l'energia de fora. Per això la Unió Europea va aprovar la directiva EPBD (*Energy Performance of Buildings Directive*). La directiva obliga a emetre certificats energètics i demana a cada estat membre un pla per renovar els seus edificis.

El projecte va néixer en una hackató del Màster en Ciència de Dades de la Universitat de Girona, el 2025. Els participants havien de crear eines amb dades obertes sobre habitatges. La idea va créixer i es va convertir en un treball de final de màster, ara presentat resumidament.

<div class="deco deco--right" id="deco-eina" style="--columns: 3; --rows: 3; margin-top: 4rem" aria-hidden="true"></div>

## Què pots fer amb aquesta eina?

[L'eina](/eina.html) està pensada per ajudar administracions, tècnics i professionals de la rehabilitació a decidir on actuar primer. A partir de les qualificacions energètiques i d'altres dades dels edificis, mostra al mapa quines zones necessiten amb més urgència una renovació.

Amb l'eina pots:

- Localitzar els municipis i les seccions censals amb els edificis menys eficients i més contaminants.
- Creuar aquestes dades amb la renda per decidir on prioritzar la rehabilitació i reduir més les emissions.
