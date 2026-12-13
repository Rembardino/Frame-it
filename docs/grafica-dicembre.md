# Grafica e animazioni, dicembre 2026

Cosa è cambiato nell'aspetto del gioco e dove mettere le mani.

## Immagini generate (Codex, `gpt-6.3-astra`)

| Cosa | File | Dove si usa |
| --- | --- | --- |
| Cielo di giorno e al tramonto | `src/assets/world/sky-*.webp` | `panorama()` in `src/render/atmosphere.ts` |
| Erba rasata, prato, asfalto, terra rossa | `src/assets/world/{turf,meadow,asphalt,clay}.webp` | `photoDetail()` in `src/render/atmosphere.ts` |
| Foglie e ciuffi d'erba trasparenti | `src/assets/world/{leaf-*,grass-tuft}.webp` | `src/render/foliage.ts` |
| Tessere degli sport nel menu | `src/assets/menu/*.webp` | `src/main.ts`, `#sports` in `src/style.css` |

Per rifarle: nuovi PNG con gli stessi nomi in una cartella, poi `node scripts/prepare-world-art.mjs <cartella>`.
Gli originali restano in `artifacts/world-art`. Se un cielo o una trama non si carica, resta il disegno fatto nel codice.

## Luce e mondi

- Riflessi d'ambiente in tutti gli sport (`ambientReflections`): cielo all'aperto, file di lampade nei palazzetti.
- Golf e ciclismo: alberi a foglie mossi dal vento, erba alta, colline all'orizzonte, acqua con increspature (`src/render/outdoor.ts`).

## Animazioni (catalogo 8)

- **Mani**: le dita si chiudono in tutti gli sport (rilassate, a pugno in corsa, strette su racchetta, mazza e manubrio): `handShape()` in `src/render/characters.ts`. I guanti del portiere seguono la mano vera.
- **Calcio**: caricamento del tiro animato in Blender (`blender_football_windup`); la corsa continua fino all'ultimo passo.
- **Boxe**: combinazioni da tre colpi (`blender_boxing_combo_*`), con i pugni negli istanti in cui la simulazione li assegna (0,45, 0,95 e 1,55 s: se cambiano in `src/sim/sports/boxing.ts` vanno cambiati anche in `scripts/blender/clips.py`).
- **Ciclismo**: manubrio da corsa con le leve, schiena curva, caviglie che accompagnano la pedalata.
- **Basket**: la palla tenuta resta fra i palmi in ogni gesto.
- **Pallavolo e basket**: nei salti il bacino scende con le ginocchia, prima i piedi restavano sospesi a inizio e fine gesto.

I replay salvati con un catalogo precedente usano ancora le loro clip.

## Falli, cartellino e battute

- **Fallo**: il difensore affianca la vittima in corsa e parte in scivolata solo a distanza utile (passo `tackle` nei copioni, `slideTackle` in `src/sim/match.ts`); la caduta arriva al contatto. Stesso passo per lo steward nelle invasioni di campo.
- **Clip**: `FOULS` in `scripts/annotate-clips.mjs` toglie dalle scivolate due clip che mostravano chi subisce e aggiunge il gruppo `footballFall`. Dopo `annotate-clips.mjs` va sempre lanciato `npm run clips`, altrimenti il catalogo torna a 4.
- **Cartellino**: oggetto in mano all'arbitro di calcio (`yellowCard` in `src/render/equipment.ts`), visibile solo mentre lo mostra.
- **Battute**: tennis e pallavolo battono da `SERVE_X`, 1,1 m dietro la linea di fondo; il limite del campo in `src/sim/locomotion.ts` lascia lo spazio.
- **Controlli**: `npm run check`, `check:courts` e `check:volleyball` falliscono se un fallo avviene senza contatto o se si batte da dentro il campo.
