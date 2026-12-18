# Animali e varianti della tennista

Per rigenerare cane da pastore, mucca, lepre, rondine e gabbiano eseguire `npm run animals:model`. Per una sola specie usare ad esempio `npm run animals:model -- dog`. Lo script `scripts/prepare-animals.mjs` avvia Blender 5.3 con `scripts/blender/animals.py`, ritaglia i campioni di `scripts/blender/animals.webp` e scrive i GLB in `src/assets/animals/`. Impostare `BLENDER` se l'eseguibile è in un'altra cartella.

Il gioco carica cane e gabbiano per le sorprese in tribuna. Il ciclismo aggiunge mucca, cervo, rondine e aquila. Il golf aggiunge lepre, cervo, rondine e anatra. Le pose dipendono dalle tappe del percorso, dalla distanza e dal tempo della simulazione, anche durante il replay.

L'aquila conserva il modello originale di `eagle.zip` e alterna planata, virata e battito. Il convertitore delle aquile è `scripts/prepare-animal-models.mjs`. Per cervo e anatra vedere [Animali del golf](golf-animals.md).

La tennista usa sei varianti dello stesso modello importato: capelli lunghi con visiera, caschetto, taglio corto, chignon, coda e riga laterale. Cambiano anche colore dei capelli, carnagione e proporzioni del viso. Le geometrie vengono conservate in cache; ossa, snodi e animazioni originali rimangono disponibili. Il campo `appearance`, già registrato nelle clip, seleziona anche la variante durante il replay. Le varianti sono usate anche dalla golfista e dagli altri personaggi che condividono il modello Carol.

Nomi e sigle dei club sono tradotti nelle cinque lingue dell'app in `src/i18n/teams.ts`, compresi menu, tabellone, schermo nello stadio e ticker dei replay. I nomi personali di pugili, tennisti e golfisti mantengono la grafia originale. I salvataggi continuano a conservare chiavi e ID indipendenti dalla lingua.

Controlli mirati: `npm run check:animals`, `npm run check:tennis-looks`, `node scripts/check-i18n.mjs --teams`, build e controllo offline. Anteprime: `artifacts/animals/review/` e `artifacts/tennis-looks/six-styles.png`.
