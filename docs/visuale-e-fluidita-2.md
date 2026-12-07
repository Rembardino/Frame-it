# Visuale e fluidità, secondo giro (18/11/2026)

Richiesta: rifare la visuale e la fluidità dei giochi (soprattutto tennis, pallavolo e boxe), allenatori diversi,
togliere la figura femminile, più oggetti negli stadi, bandiere e asciugamano meno finti. Blender e Codex liberi.

## Personaggi

- **Niente più modello femminile** (`athlete-carol.glb`, `carolAppearance.ts` e `check-tennis-looks.mjs` eliminati).
  Nel tennis e nel golf giocano due uomini; i nomi femminili del catalogo tennis/golf sono diventati maschili (`src/teams.ts`).
  Steward e spettatori dei momenti segreti usano i modelli maschili.
- **Allenatori per sport** (`src/render/staff.ts`): giacca e cravatta, camicia e cravatta con occhiali, tuta della squadra,
  polo col cappellino (e a volte occhiali da sole), maglione con occhiali, secondo della boxe con asciugamano in spalla, caddie.
  Il tipo dipende dal club, così cambia da una partita all'altra; i due allenatori della stessa partita non sono mai uguali.
  Hanno anche capelli (scuri, brizzolati, calvi), barba e pancia diversi.
- **Capi nuovi in Blender** (`scripts/blender/gear.py`, `npm run gear`): maniche lunghe, pantaloni lunghi, giacca aperta a V,
  maniche della giacca, cravatta, cappellino, occhiali (montatura e lenti scure), asciugamano sulla spalla. Ritagliati o misurati
  sul corpo del modello, quindi seguono le ossa. Nuovo file `gear-polo.glb` per il modello in polo.
  Correzione: il corpo del modello in polo non è legato all'osso Hips, ora i capi si agganciano al primo osso in comune.

## Animazioni

- **Tennis**: dritto, rovescio a una mano e servizio animati a mano in Blender (`scripts/blender/clips.py`, catalogo 7):
  rotazione di spalle e anche, peso che passa dalla gamba dietro a quella davanti, lancio di palla e posizione "a trofeo",
  accompagnamento sopra la spalla. All'impatto la mano con la racchetta va sul punto e con l'orientamento della simulazione
  (la palla parte sempre dal piatto corde).
- **Tennis, spostamenti**: le braccia passavano di colpo dalla posa d'attesa a quella di corsa a 0,8 m/s; ora sfumano con la
  velocità. Scatti delle mani sugli spostamenti laterali da 0,23 a 0,10 m (sonda `artifacts/jerk-probe.mjs`).
- **Boxe**: i pugni partivano già a metà traiettoria con una fusione di 0,08 s; ora 0,14 s (il guantone resta agganciato al
  bersaglio all'impatto). Scatti da 13,5 a 5 ogni mille campioni, ganci da 0,35 a 0,2 m.
- **Pallavolo**: i loop non hanno giunzioni rotte; i gesti restano quelli del giro precedente.

## Stadi

- **Cartelloni LED con sponsor inventati** generati con Codex (VOLTA, NORDA, KAPPO, ORBIS, FERRO, LUMA) alternati a FRAME IT e
  LIVE SPORTS TV (`src/assets/stadium/sponsors.webp`).
- **Oggetti nuovi in Blender** (`scripts/blender/arena.py`, `npm run props`): bidone dell'acqua, porta-borracce, borsoni,
  carrello dei palloni da pallavolo, cesto delle palline, sedie dei tennisti con tavolino, portasciugamani, telecamere TV su
  treppiede, postazioni dei fotografi, asciugamano sulla corda del ring. Disposti per sport in `venueDetails()` (stage.ts).
- **Bandiere**: telo più fitto, onde che partono dall'asta e crescono verso il bordo, pieghe che prendono luce
  (`waveCloth` in crowd.ts); vale anche per le bandierine d'angolo del calcio, ora con l'asta a strisce.
- **Boxe**: asciugamano lanciato rifatto (telo di spugna con texture generata, sbatte in volo e si accartoccia sul tappeto);
  trama del tappeto del ring dalla texture generata (`canvas.webp`).

## Strumenti

- `artifacts/stroke-strip.mjs <tag> <sport> <pose,pose>`: fotogrammi di lato appena un atleta entra nelle pose indicate.
- `artifacts/towel-shot.mjs <tag> boxe`: forza il lancio dell'asciugamano e ne fotografa volo e atterraggio.
- `artifacts/portrait.mjs <tag> <sport> c0,c1`: ritratti dei due allenatori.

## Fisica di tennis e pallavolo (seconda richiesta dello stesso giorno: "il tennis a volte scatta e anche la pallavolo")

- **Traiettorie con la gravità vera** (`src/sim/sports/netBall.ts`): l'arco viene dal tempo di volo (g = 9,8; 11 nel tennis per il
  top spin). Una palla più lenta sale di più invece di galleggiare a mezz'aria.
- **Rimbalzo del tennis**: la palla tocca terra nello stesso punto, ma dopo il rimbalzo rallenta (circa -30%) e risale lungo una
  parabola; prima risaliva in linea retta alla stessa velocità.
- **Palla morta a fine punto**: prosegue con la sua velocità, rimbalza sempre più bassa, rotola, si ferma contro rete e cartelloni.
  Prima si fermava di colpo dove finiva la traiettoria.
- **Ritorno a chi batte**: finita l'esultanza la palla gli viene lanciata con un arco (prima planava in linea retta attraverso il
  campo); si serve solo quando è in mano.
- **Lancio di palla del servizio**: gravità vera (prima tripla, la palla schizzava via dalla mano); la palla segue la mano libera con
  una molla smorzata invece di inseguirla a 22 m/s partendo da ferma (scatto a ogni battuta).
- **Copioni del regista**: il primo colpo di un evento spetta a chi riceverà davvero la palla (`nextToPlay`); prima la squadra era a
  caso e la palla scivolava attraverso il campo fino a un giocatore che non l'aveva. Il copione aspetta il lancio di ritorno.
- **Giocatori**: accelerazione 12 m/s² invece di 18 (partenze e frenate da atleta, non a scatto); i tempi di arrivo alla palla
  tengono conto del tempo per accelerare.
- **Fusione dei gesti**: un braccio che va da giù a sopra la testa (battuta, schiacciata, muro) gira quasi di mezzo giro; la fusione
  ora tiene la strada scelta all'inizio (`slerpPath` in characters.ts) invece di cambiarla a metà, quando il braccio saltava
  dall'altra parte del corpo. Battuta della pallavolo: scatto della mano da 0,58 a 0,10 m.
- Misure: `artifacts/glide-probe.mjs` (palla che scivola o resta ferma in aria: 0 casi in 150 s di tennis e di
  pallavolo), `artifacts/ball-trace.mjs`, `artifacts/script-debug.mjs` (un copione passo per passo), `artifacts/jerk-probe.mjs`.

## Terzo giro (stesso giorno): copioni, pallavolo, basket, calcio, boxe, allenatori, mucche

Segnalazioni: tennis che a volte si blocca; pallavolo col ricevitore che poi "schiaccia" o non fa partire la palla; schiacciate e
tiri/passaggi del basket innaturali; allenatori con la camminata da pugile; palla sospesa durante l'invasione nel basket; il
calciatore che carica il sinistro e tira col destro; colpi e reazioni della boxe poco naturali; mucche del ciclismo brutte.

- **Copioni con il servizio** (`atServe`, director.ts): partono solo a inizio punto, con tutti ai posti e la palla in mano a chi
  batte (prima, dopo la correzione del giro precedente, partivano a metà scambio: il ricevitore si metteva a servire). Quelli di
  scambio partono solo durante lo scambio. La battuta normale aspetta 0,4 s ai posti, il tempo per il regista di scegliere.
  Pallavolo: ruolo "Battitore" (un difensore della squadra al servizio) al posto di un giocatore di rete a caso.
  Sonda `artifacts/stuck-probe.mjs`: 0 palle bloccate e 0 doppi tocchi in 200 s di tennis e di pallavolo.
- **Schiacciata della pallavolo** (`blender_volley_spike_jump`, catalogo 7): carica con le braccia indietro, stacco, arco e
  freccia, colpo in cima al salto (a metà gesto, `SPIKE` in motion.ts), atterraggio. Prima colpiva dopo 0,24 s mentre ancora saliva.
- **Basket**: tiro con la palla dal petto alla fronte e poi l'estensione (prima a braccia tese sopra la testa per tutto il gesto),
  passaggio dal petto, ricezione che porta la palla al petto; il punto d'arrivo del passaggio insegue le mani a velocità limitata
  (prima la palla deviava fino a 2,2 m in un fotogramma). Gioco fermo: la palla lasciata a mezz'aria cade e rimbalza.
- **Calcio**: la carica del tiro è sulla gamba che poi calcia; le clip mancine vengono specchiate (piede misurato sul rig,
  `kickFoot` in characters.ts).
- **Boxe**: la reazione segue il colpo (diretto leggero, gancio di lato, montante, corpo, fianco: `HIT_REACTIONS`, scelte a vista
  con `artifacts/recoil-sheet.mjs`); spinta all'indietro di chi incassa; scatto fisico della testa/del busto smorzato
  (`hitSnap`); schivata nuova da 0,45 s in Blender (`boxingSlip`, la clip di 2,2 s andava compressa 5 volte).
- **Allenatori, steward, spettatori**: camminano guardando dove vanno, con la camminata normale (prima passi laterali da atleta in
  guardia).
- **Mucche** modellate in Blender (`cow`, `cow_leg` in country.py), con le zampe che seguono il passo.
- Strumenti nuovi: `stuck-probe.mjs`, `session-debug.mjs`, `follow.mjs`, `gesture-sheet.mjs`, `recoil-sheet.mjs`,
  `court-jump.mjs`, `basket-stop.mjs` (tutti in artifacts/).
