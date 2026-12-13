# Palazzetti al coperto, staff e boxe (18/11/2026, sera)

## Fatto con Blender e codice

- **Palazzetto** (`src/render/hall.ts`, `INDOOR` in config.ts) per basket, pallavolo e boxe: pareti a pannelli con fascia imbottita, soffitto con travi,
  file di fari appesi (anello sopra il ring nella boxe, con fasci di luce nel fumo), striscioni da torneo. Misure ricavate dalle tribune.
  Colori per sport (basket blu/arancio, pallavolo azzurro/giallo, boxe scura con rosso). Niente cielo, luna, torri faro e tettoia.
- **Oggetti nuovi** (`scripts/blender/arena.py`, `npm run props`): tabellone a quattro facce appeso (le facce mostrano il punteggio vivo),
  tunnel dei giocatori e porte d'uscita con insegna verde nei cantoni fra tribune e pareti, orologio dei 24 secondi (basket).
- **Boxe**: luci di sala sopra le tribune e pareti più chiare (prima era tutto nero fuori dal ring); gradini delle tribune scuriti (effetto scacchiera).
- **Capi nuovi** (`scripts/blender/gear.py`, `npm run gear`): fascia per la fronte, cordino con fischietto, fascia da capitano.
  Fascia in basket/pallavolo/tennis a rotazione, fascia da capitano nella pallavolo, fischietto agli arbitri di basket e pallavolo.
- **Arbitri**: basket in grigio, pallavolo in bianco, tutti con fischietto (prima giallo fluo da calcio).
- **Libero** nella pallavolo: ultimo di ogni squadra in maglia di colore opposto (`riderKit`, cyclingKit.ts).
- **Boxe, colpi a vuoto**: l'attaccante fa un passo avanti (locomotion.ts, boxing.ts); fuori portata (`REACH` 1,4 m) il guantone non viene più
  tirato sul viso e l'avversario schiva. Sonda: `node artifacts/punch-probe.mjs`.

## Fatto con Codex (19/11, crediti tornati)

Immagini in src/assets/stadium, ritagliate da `node scripts/prepare-hall-art.mjs <cartella PNG>` (originali in artifacts/hall-art):
1. `wall-sponsors.webp`: 16 pannelli sponsor inventati 6:1, due per sport sulla fascia imbottita delle pareti (hall.ts).
2. `banners.webp`: 6 striscioni da torneo (due per sport) al posto del disegno nel canvas (hall.ts).
3. `floor-logo.webp`: logo FRAME IT / LIVE SPORTS sul disco centrale del basket e sul bordo lontano (stage.ts), sulle linee di fondo della pallavolo e al centro del ring (sportCourts.ts).
4. `gym-emblems.webp`: 6 stemmi di palestre di boxe sulla gonna del ring (sportCourts.ts).
Se un'immagine non si carica restano i disegni di prima.

Non fatto: seconda serie di stemmi dei club con la palla dello sport.

## Ancora aperto

- Scatti dei ganci/montanti e del passaggio verso l'esultanza (misurati ma non corretti; in parte sono il vero movimento rapido del pugno).
- Combinazioni di jab: fatte a dicembre 2026, vedi [grafica-dicembre.md](grafica-dicembre.md).
- Schivata che parte fino a 0,2 s dopo il pugno quando la distanza al lancio era già al limite.
