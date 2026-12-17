---
title: Metodologia
toc: true
---

```js
const stats = await FileAttachment("./data/dedup_stats.json").json();
const fmt = (n) => (n ?? 0).toLocaleString("ca-ES");
const pct = (n, d) => d ? `${((100 * n) / d).toLocaleString("ca-ES", {maximumFractionDigits: 1})} %` : "—";
const dataCa = (iso) => new Date(iso).toLocaleDateString("ca-ES", {day: "numeric", month: "long", year: "numeric"});
```

# Metodologia

<h2 id="deduplicacio-de-certificats">Deduplicació de certificats</h2>

Totes les vistes de l'eina (el mapa per zones, l'histograma, el mapa de punts i els recomptes) mostren **una entrada per immoble, amb el seu certificat vàlid més recent**. Aquesta secció explica com passem dels certificats del registre a immobles, quines proves hi ha darrere de cada regla i on es poden equivocar.

Les xifres d'aquesta pàgina s'actualitzen amb cada càrrega setmanal de dades (darrera execució: ${dataCa(stats.run_date)}; certificat més recent: ${dataCa(stats.latest_certificate_date)}). Les que porten la marca *(anàlisi)* venen de l'estudi inicial sobre la descàrrega completa del registre (1.341.614 certificats) i no s'actualitzen soles.

### El problema

El [registre de certificats d'eficiència energètica](https://analisi.transparenciacatalunya.cat/Energia/Certificats-d-efici-ncia-energ-tica-d-edificis/j6ii-t3w2) recull **certificats**, no immobles:

- un mateix immoble pot tenir diversos certificats (perquè s'ha tornat a certificar en vendre'l o llogar-lo, perquè el certificat ha caducat o perquè s'ha entrat dues vegades);
- una mateixa referència cadastral pot correspondre a diversos habitatges.

Si comptéssim tots els certificats, els immobles certificats més d'una vegada pesarien més que la resta. Si en guardéssim un per referència cadastral, faríem desaparèixer habitatges diferents que comparteixen referència.

### Què és la referència cadastral

Segons la [Direcció General del Cadastre](https://www.catastro.hacienda.gob.es/ayuda/referencia_catastral.htm), la referència cadastral té 20 caràcters:

- **urbana**: 7 de la finca, 7 del full del plànol, **4 de l'immoble dins de la finca** i 2 de control;
- **rústica**: província (2), municipi (3), sector (1), polígon (3), parcel·la (5), i els mateixos 4 caràcters d'immoble i 2 de control.

Els caràcters 15–18 identifiquen l'immoble dins de la finca, però **la definició no diu si aquest immoble és un sol habitatge o un edifici sencer amb diversos habitatges**. El codi `0001` vol dir simplement "el primer (o l'únic) immoble de la finca". Per tant, la referència sola no ens diu si dos certificats amb la mateixa referència són el mateix habitatge. Ho decidim a partir del que mostren les dades.

### Proves utilitzades

**Les referències són fiables.** Els dos caràcters de control es poden recalcular amb l'algorisme oficial. Els superen el 99,999 % de les referències de 20 caràcters (8 errors en 1,16 milions) *(anàlisi)*, de manera que el registre les valida en entrar-les: les repeticions no són errors de tecleig. En la darrera execució hi ha ${fmt(stats.references_invalid)} certificats amb referència no vàlida o d'una llargada inesperada, i ${fmt(stats.references_parcel_only)} amb referència de 14 caràcters (només la finca, sense codi d'immoble).

**El pis i la porta.** El registre també recull l'escala, el pis i la porta. Hem comparat, per a cada grup de referències repetides, quina part mostra més d'un pis o porta diferent. Com a referència del "soroll" (variants d'escriptura com `6è 2a` i `06 02`) prenem les referències `0002` o superiors en finques amb diversos codis, que gairebé segur són un sol immoble cadascuna:

| Referències repetides, agrupades per | Part amb més d'un pis/porta *(anàlisi)* |
|---|---|
| `0002`+ en finques amb diversos codis (soroll de referència) | 33 % |
| `0002`+ en finques amb un sol codi a les dades | 42 % |
| `0001` en finques amb diversos codis | 68 % |
| `0001` en finques amb un sol codi a les dades | **92 %** (mediana: 3 pisos/portes diferents) |

Les referències `0002`+ queden a prop del soroll: les diferències són variants d'escriptura del mateix habitatge. Les `0001` en queden molt per sobre: sovint cobreixen diversos habitatges. No en sabem la causa (pot ser que l'edifici tingui una sola referència, o que qui certifica usi la primera referència de la finca), però les dades ho mostren clarament.

**Certificats del mateix dia.** 9.960 referències tenen dos o més pisos/portes *diferents* certificats el mateix dia, cosa que no pot ser un sol habitatge certificat de nou. El 81 % són `0001` *(anàlisi)*.

**Finques dividides.** Algunes referències `0001` són en finques que també tenen referències `0002`+. Només un 9 % dels seus certificats repeteixen un pis/porta que ja apareix en una referència germana *(anàlisi)*; aquests casos es tracten a la regla 6.

### Les regles, pas a pas

A cada certificat li assignem una **clau d'immoble** i, al final, en guardem el més recent per clau.

1. **Normalitzar la referència**: majúscules, sense espais, i comprovació dels caràcters de control. Els certificats sense referència compten cadascun com un immoble.
2. **Codi d'immoble `0002` o superior**: la clau és la referència. Excepció de seguretat: si dos certificats del mateix dia tenen pis/porta diferents **i** superfícies que difereixen més d'un 10 %, la referència es divideix per pis/porta. Quan hi ha proves clares de dos habitatges, no els ajuntem.
3. **Codi `0000`/`0001`, referència de 14 caràcters o referència no vàlida**: la clau és la referència més el pis i la porta normalitzats (sense tenir en compte l'escala, que sovint falta en un dels dos certificats). Normalització:
   - majúscules, sense accents ni signes de puntuació, sense zeros a l'esquerra (`01` → `1`) i sense els sufixos ordinals després d'un número (`1r`, `2n`, `3r`, `4t`, `6è`, `1a`, `2º`);
   - les parts separades es mantenen separades (`1 2` no és el mateix que `12`), i un signe menys davant del pis indica una planta sota rasant, que no s'ajunta mai amb la de sobre (`-1`, `-01`, `-1º` → `S1`);
   - planta baixa (`BX`, `BJ`, `B`, `BAIXOS`, `BAJO`, `PB`, `0`, `LOC`) → `BX`; entresòl (`EN`, `ENT`, `ENTL`) → `EN`; principal (`PR`, `PRAL`, `PPAL`) → `PR`; àtic (`AT`, `ATIC`) → `AT`;
   - si un certificat no té pis ni porta i la referència només en té un de conegut, s'assigna a aquest.
4. **Certificats d'edifici sencer** (*Bloc d'habitatges*, en català o castellà) tenen clau pròpia i no s'ajunten mai amb els certificats d'un pis.
5. **Immobles sense pis ni porta amb dos certificats o més el mateix dia** (cases en filera, locals): es recorren per data; cada certificat s'afegeix a un subimmoble si la superfície hi difereix menys d'un 10 % i aquell subimmoble no té cap certificat aquell dia. Si no, en comença un de nou.
6. **Finques dividides**: un certificat `0001` el pis/porta del qual coincideix amb el d'un sol immoble germà (`0002`+ de la mateixa finca) s'hi ajunta: és un pis certificat amb la referència del primer immoble.
7. **Ens quedem el certificat més recent** de cada clau, després d'eliminar els valors d'emissions negatius o extrems (per sobre del percentil 97,5).

En la darrera execució: ${fmt(stats.rule2_references_split)} referències `0002`+ dividides per l'excepció de la regla 2; ${fmt(stats.rule3_blank_unit_filled)} certificats sense pis/porta assignats a l'únic pis conegut; ${fmt(stats.rule4_block_certificates)} certificats d'edifici sencer; ${fmt(stats.rule5_area_subunits_created)} subimmobles creats per superfície; ${fmt(stats.rule6_sibling_merges)} certificats ajuntats a un immoble germà.

### Principi: ajuntar només amb confiança

Quan no estem segurs que dos certificats són del mateix immoble, els mantenim separats. Els errors coneguts van en aquestes direccions:

- **Lleuger excés** en referències `0001`: un mateix habitatge escrit de dues maneres que la normalització no reconeix (per exemple, `1 1` i `1r A`) compta dues vegades.
- **Petit dèficit** quan qui certifica ha fet servir una referència vàlida però equivocada, o quan dos habitatges diferents d'una referència `0002`+ tenen certificats en dies diferents.

### Efecte sobre les xifres

<div class="grid grid-cols-4">
  <div class="card"><h2>Certificats descarregats</h2><span class="big">${fmt(stats.raw_certificates)}</span></div>
  <div class="card"><h2>Certificats vàlids</h2><span class="big">${fmt(stats.certificates_after_cleaning)}</span><p>amb coordenades, data i emissions dins de rang</p></div>
  <div class="card"><h2>Més recent per referència</h2><span class="big">${fmt(stats.per_reference)}</span><p>el criteri anterior del mapa de punts</p></div>
  <div class="card"><h2>Més recent per immoble</h2><span class="big">${fmt(stats.per_property)}</span><p>el criteri actual de totes les vistes</p></div>
</div>

Respecte als certificats vàlids, la deduplicació en treu ${fmt(stats.removed_as_recertifications)} (${pct(stats.removed_as_recertifications, stats.certificates_after_cleaning)}) com a recertificacions o entrades repetides. Respecte al criteri d'una entrada per referència, recupera ${fmt(stats.per_property - stats.per_reference)} immobles que abans quedaven amagats sota una referència compartida. Ara el mapa per zones i el mapa de punts compten el mateix: **immobles, amb el seu certificat vàlid més recent**.

### Limitacions conegudes

- Els habitatges, els locals (*terciari*) i els edificis sencers es mostren junts a totes les vistes.
- El certificat més recent pot ser el d'una obra nova que ha substituït un edifici antic. Per a una fotografia del parc actual, és el que volem.
- Els immobles sense pis ni porta que comparteixen referència (cases en filera, locals d'un centre comercial) es distingeixen només per la superfície i la data, i poden quedar mal separats.
- ${fmt(stats.missing_qual_emissions)} immobles (${pct(stats.missing_qual_emissions, stats.per_property)}) tenen un certificat sense qualificació d'emissions al registre. Es mantenen, perquè sí que tenen les emissions de CO₂ i la qualificació energètica, però al mapa de punts es veuen en gris i no compten per a la qualificació d'emissions mitjana.
