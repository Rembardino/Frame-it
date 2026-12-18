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

## Cestisti

- `npm run basket:model` dalla radice con Blender 5.3 (per un altro percorso impostare `BLENDER`). `scripts/blender/basket.py` prende scheletro e mani da `athlete-tee.glb`, modella il resto e salva la prova in `artifacts/astra`. Le sei facce inventate sono in `scripts/blender/basket-faces.webp` e `scripts/blender/basket-faces2.webp`. Per rigenerare il modello bastano questi due file, senza rifare le immagini.
- `scripts/prepare-basket.mjs` ripristina le rotazioni di riposo, allunga le braccia di 44 mm per lato e ricalcola le matrici di legame. Scrive `src/assets/characters/basket-player.glb` con tutte le varianti. `basketAppearance.ts` ne tiene una per giocatore. Il codice del club determina l'ordine di facce, tagli, corporature e accessori. Ogni quintetto ha cinque volti diversi e al massimo un rasato. `setKit` riparte dalle geometrie originali anche nei cambi di squadra durante i replay. Le tinte della pelle e dei capelli dipendono anche dall'aspetto salvato.
- Per un altro sport partire dalle misure delle articolazioni in posa di riposo. Disegnare insieme i bordi della pelle e del tessuto con gli stessi pesi, lasciare alle divise le coordinate per bordi e fasce e cambiare i colori in `setKit`. Scegliere il nuovo file in `modelForActor` solo per gli atleti di quello sport. Conservare nomi, gerarchia e rotazioni delle ossa, dita comprese.
- Verificare in partita i raccordi con braccia alzate e gambe piegate, la presa e l'appoggio delle suole. `npm run check:characters` controlla anche il limite di 12.000 triangoli e 8 disegni per cestista visibile. Per le divise e i replay usare `npm run check:appearance` e `npm run check:player-variety`.

## Ciclismo, corridori e bici

- Dalla radice eseguire `npm run cycling:model` con Blender 5.3 (per un altro percorso impostare `BLENDER`). `scripts/blender/cycling.py` usa le mani e lo scheletro di `athlete-tee.glb`. `scripts/prepare-cycling.mjs` ripristina le rotazioni di riposo, inserisce i quattro volti inventati di `cycling-faces.webp` e scrive `cyclist.glb` e `race-bike.glb` in `src/assets/characters`.
- `cyclingAppearance.ts` sceglie corporatura, calotta e occhiali e stampa le quattordici divise su una sola tela da 1024 px con i colori di `cyclingKit.ts`. I due telai condividono ruote e trasmissione. Si contano solo la calotta e il telaio visibili.
- `riding()` ricava prese, inclinazioni e gesti dai dati registrati. `cyclingRig.ts` risolve braccia e gambe nelle coordinate della bici. Se si spostano manubrio o movimento centrale in Blender, aggiornare anche i punti di presa e di appoggio. Nessuna nuova clip.
- Per verificare spalle e dorsale, osservare il ciclista da dietro in presa alta e in esultanza. I due riquadri liberi in fondo alla tela ospitano i numeri. Il limite per corridore, con occhiali e una sola calotta, è di 9.000 triangoli e 7 chiamate di disegno.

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

## Basket, movimenti del catalogo 9

I cestisti usano appoggi diversi in difesa, in palleggio e senza palla. La difesa si riconosce dalla squadra del portatore o di chi sta passando o tirando. Anche il libero si riconosce nei replay dalla preparazione di 0,7 s. Il tiro e il passaggio rilasciano al 32% del gesto, la schiacciata al 55%. Le mani seguono la palla con la cinematica inversa in `characters.ts`. La traiettoria resta quella della partita, quindi il palleggio è destro e il passaggio alto conserva il punto di uscita di quello dal petto.

Per ripetere il lavoro in un altro sport, creare gruppi dedicati in `scripts/blender/clips.py` e assegnarli in `assetMotion.ts` solo agli atleti dello sport e al nuovo catalogo. Usare `since` e, per sostituire una ripresa, `replaces`. Per un passo ciclico far coincidere prima e ultima posa, misurare `cycle` in metri e includere il gruppo in `STRIDES` per usare la distanza percorsa e le sfumature tra andature. Per un gesto singolo allineare il contatto a quello della simulazione e verificare la presa in `TOUCH`.

Rigenerare con `npm run clips`. Controllare le strisce sul modello di gioco, confrontare `node artifacts/jerk-probe.mjs basket` prima e dopo (sostituire il nome dello sport) e verificare i replay precedenti con `npm run check:characters` e `npm run check:motion`.

## Falli, cartellino e battute

- **Fallo**: il difensore affianca la vittima in corsa e parte in scivolata solo a distanza utile (passo `tackle` nei copioni, `slideTackle` in `src/sim/match.ts`); la caduta arriva al contatto. Stesso passo per lo steward nelle invasioni di campo.
- **Clip**: `FOULS` in `scripts/annotate-clips.mjs` toglie dalle scivolate due clip che mostravano chi subisce e aggiunge il gruppo `footballFall`. Dopo `annotate-clips.mjs` va sempre lanciato `npm run clips`, altrimenti il catalogo torna a 4.
- **Cartellino**: oggetto in mano all'arbitro di calcio (`yellowCard` in `src/render/equipment.ts`), visibile solo mentre lo mostra.
- **Battute**: tennis e pallavolo battono da `SERVE_X`, 1,1 m dietro la linea di fondo; il limite del campo in `src/sim/locomotion.ts` lascia lo spazio.
- **Controlli**: `npm run check`, `check:courts` e `check:volleyball` falliscono se un fallo avviene senza contatto o se si batte da dentro il campo.

## Ciclismo, paesaggio di luglio

La semina dipende dal percorso. In `cyclingFields.ts` i filari vicini occupano celle di 56 m. Fra 48 e 85 m si sovrappongono a gruppi più radi, visibili fino a 250 m e sfumati entro 294 m. Le piante conservano la propria scala. Il vento, la rotazione e il passaggio alle chiome viste dall’alto avvengono nello shader. Le radure in `cyclingMeadows.ts` restano a disposizione di mucche e cervi. Ogni superficie calpestabile espone `userData.ground`.

`cyclingScenery.ts` riunisce edifici, ponte, rive e zona tecnica. Il greto varia entro la fascia del fiume e conserva la sezione del ponte. I tifosi sono coppie orientate alla camera con vista frontale e posteriore. L’animazione usa il tempo di gara e la distanza dal gruppo.

Rigenerare i modelli dalla radice con `& 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe' -b -t 2 --python-exit-code 1 -P scripts/blender/july.py`. Il risultato è `src/assets/props/july.glb`. Il golf continua a usare `country.glb`. In `src/assets/world/` conservare i quattro atlanti ImageGen. `july.webp` contiene le piante originali, `july-flora.webp` erbe, alberi e chiome, `july-fans.webp` quattro coppie per lato e `july-stone.webp` tre facciate, coppi, conci e granito.

Per l’album eseguire `node artifacts/world-shots.mjs ciclismo-paesaggio ciclismo "&route=collinare" 6`, poi ripetere con `montagna` e `tecnico`. Solo negli scatti si nasconde anche `.edge-canvas`. Ogni giro salva viste, contatori e verifiche a passo di 10 m. Eseguire anche `node artifacts/astra/paesaggio-check.mjs` e `node artifacts/astra/animali-eventi.mjs ciclismo montagna tecnico`. Il [rapporto delle fasi 2 e 2b](../artifacts/astra/ciclismo-2-rapporto.md) distingue il margine per vista dal limite assoluto per telefono.

## Calcio, aspetto dei giocatori

- Dalla radice eseguire `npm run football:model` con Blender 5.3 (oppure impostare `BLENDER`). `scripts/blender/football.py` riusa lo scheletro e le mani di `athlete-tee.glb`. Il preparatore ripristina le rotazioni di riposo e incorpora gli otto volti originali di `scripts/blender/football-faces.webp`. Per misurare le clip resta disponibile il vecchio `footballer.glb`.
- Solo calciatori, portieri e arbitro usano `src/assets/characters/football-player.glb`. In `footballAppearance.ts` ogni atleta conserva un corpo, un viso e un taglio. `setKit` riparte dalla geometria di base e ridisegna la divisa su una tela da 512 px. I numeri e lo stemma usano zone distinte. Contare anche le ombre del sole, per un massimo di sei disegni e 9.000 triangoli.
- Dopo modifiche a scarpe, mani o polsi verificare appoggio dei tacchetti, presa e cartellino con `node artifacts/calcio-extra.mjs calcio-dopo calcio`. Le tavole in `artifacts/look/calcio-dopo/` includono `teste-calcio.jpg` e `confronto-calcio.jpg`. Le prove delle dodici squadre e del ritorno alle divise iniziali sono in `scripts/check-character-assets.mjs`.

### Calcio, rifiniture della fase 1b

- Con `npm run football:model` si rigenerano anche le orecchie, le ciocche, le maniche unite al giro e le scarpe basse. Il preparatore uniforma le normali lungo i tagli delle UV. Il modello arriva a 8.960 triangoli e tre disegni più tre ombre.
- Il colore di guance e tempie guida la tinta di tutta la pelle. Lo shader sfuma il ritratto prima delle orecchie e dirada i capelli lungo il bordo. Dopo una modifica controllare prima `teste-calcio.jpg` dai quattro lati e poi `luce-calcio.jpg` al sole e in ombra.

## Calcio, movimenti del catalogo 9

- Il modello resta quello della fase 1b. Il comando esistente è `npm run football:model`. Per i movimenti eseguire `npm run clips`. Blender 5.3 legge `scripts/blender/clips.py` e il preparatore aggiorna la libreria condivisa. Le nuove clip hanno `since=9`. Per cambiare una ripresa di un gruppo già usato solo nel calcio, usare anche `replaces=True`. Per un gruppo condiviso creare un nome nuovo, come `footballSet` per il portiere.
- In `assetMotion.ts` le quattro attese dipendono da distanza, possesso e abitudini. Le andature avanzano con la distanza. Per modificare `boot_step` misurare lo spostamento della punta in appoggio sul modello di gioco. Il busto accompagna la differenza tra velocità effettiva e velocità filtrata. In `characters.ts` i piedi si avvicinano al pallone e le mani del portiere lo seguono nella presa.
- La simulazione avvia il volo a inizio calcio. Il caricamento porta già la scarpa sulla palla. La chiave al 10% del gesto resta sul punto di rilascio, stimato dalla fase del passo e dalla velocità registrate. Un tiro veloce ha già superato quel punto. La scivolata raggiunge la massima estensione a `TACKLE_HIT` (0,35 s). La risalita è compresa nella durata della caduta.
- Confrontare i due cataloghi in `artifacts/look/calcio-mosse-dopo/index.html` e controllare la fluidità con `node artifacts/jerk-probe.mjs calcio`. Il minuto dalla camera TV è in `tv-60s.webp` nella stessa cartella.

### Calcio, correzioni della fase 2b

- Per il modello resta `npm run football:model`. Per queste modifiche basta `npm run clips`. La rincorsa finisce sul pallone e la chiave di contatto resta a 45 ms. Tiro di potenza, piazzato e lancio lungo proseguono fino a 0,60 s, sfumando nel passo successivo. Il passaggio di interno dura 0,45 s.
- Nello scatto `sprint_step` calcola gli angoli con una B-spline cubica periodica. Misurare sul giocatore la linea bacino–collo e la traiettoria della scarpa. Nella scivolata il fianco ruota sulla coscia sinistra e la mano sostiene il peso. Il piede destro si distende a 0,35 s.
- Nel [confronto in gioco](../artifacts/look/calcio-mosse-dopo/index.html) le strisce a tre righe mostrano in ordine il catalogo 8, la fase 2 e la fase 2b. Per controllare la fluidità ripetere `node artifacts/jerk-probe.mjs calcio`.

## Boxe, aspetto dei pugili

- Eseguire `npm run boxing:model` con Blender 5.3. Il sorgente `scripts/blender/boxing.py` usa lo scheletro di `athlete-tee`. I sei ritratti inventati in `scripts/blender/boxing-faces.webp` provengono dal [foglio di studio](../artifacts/astra/boxe-concept.png). Il preparatore ripristina le rotazioni di riposo e genera la mappa delle normali.
- `boxing-player.glb` serve soltanto per i due pugili. `BoxingAppearance` seleziona un volto per angolo e adatta la corporatura. Un solo canvas colora pantaloncini, calze, scarponcini e guantoni. La punta del guantone dista 225 mm dal polso anche dopo la normalizzazione. Le suole seguono piede e dita.
- Il sudore segue il tempo della partita. Per i segni dei colpi si legge il punteggio avversario, anche durante il replay. Per verificare profili, capelli e fatica eseguire `node artifacts/boxe-teste.mjs boxe-dopo boxe 0,1 2`. Controllare anche il bordo dei pantaloncini sul ginocchio piegato nel [gancio](../artifacts/look/boxe-dopo/pose-boxe-hook-0-lato90.jpg) e il [confronto in partita](../artifacts/look/boxe-dopo/confronto-boxe.jpg).

### Boxe, correzioni dei pugili della fase 1b

- Rigenerare con `npm run boxing:model`. In `boxing.py` i nove anelli del collo distribuiscono la flessione tra `Spine2`, `Neck` e `Head`. La nuca usa lo spazio a destra degli stinchi nella mappa delle normali. Il solco lombare si attenua prima del bordo condiviso con la fascia.
- Ripetere `node artifacts/boxe-teste.mjs boxe-dopo2 boxe 0,1 2`. Nella [tavola delle nuche](../artifacts/look/boxe-dopo2/nuche-boxe.jpg) le prime tre colonne mostrano la guardia di gara da dietro, di tre quarti e di lato. Le altre quattro aggiungono soltanto per la foto la flessione, le due rotazioni e l'estensione. Verificare il profilo del calvo e i ricci nelle [teste](../artifacts/look/boxe-dopo2/teste-boxe.jpg).
- Ripetere `node artifacts/boxe-dettagli.mjs boxe-dopo2 boxe` per le spalle, poi `node artifacts/boxe-confronto-1b.mjs` per il [confronto](../artifacts/look/boxe-dopo2/confronto-boxe-1b.jpg). La guardia di partenza si trova in `artifacts/look/boxe-1b-prima/`.

### Boxe, massimi della fase 1c

- Eseguire `npm run boxing:model`. In `scripts/blender/boxing.py` le forme Kord e Zeno condividono vertici, pesi e coordinate UV. La tabella `mass` indica semilarghezza, ventre e dorso in millimetri. I bordi di fascia, orli e calze seguono le due forme. Per le spalle controllare anche la guardia dopo ogni modifica ai pesi.
- `prepare-boxing.mjs` salva le posizioni e le normali come attributi del corpo. `BoxingAppearance` li seleziona al cambio di divisa e usa la mappa dei massimi a intensità 0,88. La mappa standard è condivisa dai guantoni e dalle altre corporature. Lo scheletro e la misura per la statura restano quelli di base.
- Eseguire in sequenza `node artifacts/boxe-1c.mjs boxe-1c boxe full`, poi lo stesso comando con `tv` al posto di `full`, quindi `node artifacts/boxe-2b-spalle.mjs boxe-1c boxe`. Per mettere accanto le immagini di partenza e quelle nuove eseguire `node artifacts/boxe-1c-confronto.mjs`. Controllare [KORD in guardia](../artifacts/look/boxe-1c/kord-utente-confronto.jpg), [entrambi i massimi](../artifacts/look/boxe-1c/confronto-boxe-1c.jpg) e [i colpi](../artifacts/look/boxe-1c/colpi.jpg).

- Per controllare le altre due sagome usare `node artifacts/boxe-1c.mjs boxe-1c boxe angoli`. Con `tv-gesti` si ottengono [i ritagli della telecamera di gioco](../artifacts/look/boxe-1c/tv-gesti.jpg). Le colonne mostrano VOLT, TORQ e KORD. Le righe mostrano guardia, jab, diretto e gancio.

### Boxe, fase 2 — movimento (catalogo 9)

- Il modello della fase 1 si rigenera con `npm run boxing:model`. Per cambiare i movimenti basta modificare la sezione della boxe in `scripts/blender/clips.py` e lanciare `npm run clips`. Conservare i gruppi storici e assegnare `since: 9` alle nuove clip.
- In `assetMotion.ts` l'id del pugile sceglie una delle due guardie per tutte le direzioni. Il montante si distingue dal gancio tramite la posa. Per il colpo al corpo conta il gesto. Dichiarare la mano in `hand` e, per le serie, mano e tipo in `hits` a 0,45, 0,95 e 1,55 s. Il contatto del singolo cade al 32%.
- Mantenere lo stesso ordine in `boxingFall`, `boxingDown` e `boxingRise`. Al 62% della caduta si passa al respiro a terra. La prima chiave della risalita coincide con l'ultima a terra.
- Ripetere le riprese con `node artifacts/boxe-mosse.mjs boxe-mosse-dopo boxe`, poi con `boxe-circle.mjs` e `boxe-varianti.mjs` nella stessa cartella e con gli stessi argomenti. Per la TV usare `node artifacts/boxe-tv.mjs boxe-mosse-dopo boxe 8 10 12`. Aprire il [confronto sincronizzato](../artifacts/look/boxe-mosse-dopo/index.html) e controllare anche le strisce intere.
- Misurare separatamente con `node artifacts/boxe-ik.mjs boxe` (correzione media del polso al contatto sotto 12 cm) e `node artifacts/jerk-probe.mjs boxe` (meno di 3,5 scatti per mille).

### Boxe, correzioni dei movimenti della fase 2b

- Rigenerare il pugile con `npm run boxing:model` e la libreria con `npm run clips`. La clavicola accompagna il braccio nelle pose libere. Per la guardia e i pugni si muove prima del calcolo del gomito. Verificare [i cinque angoli](../artifacts/look/boxe-mosse-dopo2/spalle.jpg) con `node artifacts/boxe-2b-spalle.mjs boxe-mosse-dopo2 boxe`.
- Ripetere `node artifacts/boxe-2b.mjs boxe-mosse-dopo2 boxe punch`. La quarta immagine mostra il contatto, la sesta la risposta dopo 100 ms. Di fronte, ogni coppia mostra i due pugili nello stesso istante. Il passo dipende dalla distanza e il polso si ferma prima del bersaglio, tenendo conto dei 225 mm del guanto.
- Sostituire `punch` con `ground`, `measure` o `winner` per le cadute, le quote in millimetri rispetto al tappeto e le tre esultanze. Le quote si misurano sui vertici dopo la deformazione, per tutte e tre le corporature. La risalita dura 1,2 s.
- Rifare le altre strisce con `node artifacts/boxe-mosse.mjs boxe-mosse-dopo2 boxe block crouch recoil combo fall getUp celebrate`, poi le varianti e il giro come nella fase 2. Per il [confronto](../artifacts/look/boxe-mosse-dopo2/confronto-boxe-2b.jpg) eseguire `node artifacts/boxe-confronto-2b.mjs`.

## Calcio, stadio e pubblico (fase 3)

- `npm run stands:model` esegue Blender 5.3 in background. `scripts/blender/stands.py` costruisce gambe, busto e testa. `scripts/prepare-stands.mjs` conserva lo scheletro di `crowd.glb`, riduce a 512 px i quattro volti inventati di `basket-faces.webp` e scrive `supporters.glb`. Il vecchio pubblico resta negli sport con drone.
- Nei cinque sport con tribune si cuociono le stesse sette pose. `supporters.ts` sceglie il dettaglio per posto, distanza e zoom, lasciando le gambe in comune. Le coordinate UV identificano i tessuti. Pelle e variante occupano l’ultimo attributo libero, 16 su 16. Per le prove usare `npm run check:crowd` e `npm run check:stands`.
- Solo nel calcio, `footballGround.ts` gestisce taglio, lamelle e ombre dei fari. `footballGoals.ts` muove la rete con la cue `net` e il tempo della partita. La tribuna dietro l’operatore in `footballStands.ts` non offre posti alle scenette.
- Per ripetere il [confronto](../artifacts/look/stadio-dopo/index.html) eseguire `node artifacts/world-shots.mjs stadio-dopo calcio "" 8` e ripetere con `basket`, `pallavolo`, `tennis` e `boxe`. Per i particolari usare `node artifacts/stadio-extra.mjs stadio-dopo calcio` e `node artifacts/stadio-teste.mjs stadio-dopo calcio`. [Misure e verifiche](../artifacts/astra/stadio-misure.md).

## Boxe, ring e serata (fase 3)

- `npm run ring:model` avvia Blender 5.3 con `scripts/blender/ringside.py` e genera soltanto `src/assets/props/ringside.glb`. Il quadrato delle corde misura 6,10 m, la tela è a quota zero e il pavimento a −1 m. La boxe ignora i vecchi oggetti `ring` e `ring_rig` di `arena.glb`.
- `boxingRing.ts` disegna vinile, cuciture, sponsor e usura della tela. L’angolo vicino all’obiettivo si nasconde e le corde sfumano. Le postazioni usano copie del pubblico con una posa separata per i fotografi. `stage.ts` assegna l’unica mappa d’ombra al faro caldo. `hall.ts` nasconde l’americana nelle viste dall’alto.
- Per ripetere il [confronto](../artifacts/look/ring-dopo/index.html) eseguire `node artifacts/world-shots.mjs ring-dopo boxe "" 8`, poi ripetere con `basket` e `pallavolo`. Per luci, pelli, intervallo e caduta usare `node artifacts/ring-extra.mjs ring-dopo boxe "" 8`. Lo scambio e la caduta sono pose di prova nel motore. TV e intervallo vengono dalla partita.
