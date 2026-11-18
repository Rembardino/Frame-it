# Giocatori più curati e movimenti senza scatti

Lavoro del 13 novembre 2026, dopo [blender-scenografia-e-gesti.md](blender-scenografia-e-gesti.md). Non ancora pubblicato.
Tre parti: perché i giocatori andavano a scatti (e la correzione), i gesti nuovi fatti in Blender per pallavolo e basket, l'abbigliamento sportivo modellato in Blender sul corpo dell'atleta.

## Perché andavano a scatti

Misurato, non a occhio: `artifacts/jerk-probe.mjs` segue mani, piedi, testa e bacino di ogni atleta a 60 fotogrammi al secondo e segnala i salti di posizione in un solo fotogramma. Nella pallavolo e nel basket quasi tutti i salti (fino a un metro e mezzo per una mano) non venivano dai gesti, ma dalle **andature**: corsa, passo laterale, arretramento, attesa.

- La scelta dell'andatura cambia a soglie di velocità e di direzione. La sfumatura copriva una sola delle due: quando cambiavano insieme, la ripresa veniva sostituita di colpo. Ora ogni andatura ha un peso che si muove nel tempo (`GAIT_FADE`, 0,24 s in `src/render/characters.ts`): quella nuova entra mentre la vecchia esce continuando a camminare.
- Tornando alla posa normale veniva pescata un'altra corsa dallo stesso gruppo: anche quel cambio ora sfuma.
- Un gesto nuovo partiva dalla posa precedente "come sarebbe adesso", non da quello che si vedeva: due cambi ravvicinati (muro, poi delusione) davano un salto. Ora parte dall'ultimo fotogramma mostrato.
- Le mani legate alla palla (tiro, schiacciata) si agganciavano di colpo a sfumatura finita: ora ci arrivano insieme al gesto.
- La corsa in diagonale ripeteva in ciclo una ripresa di "cambio di direzione", che non è un'andatura: dal catalogo 6 non viene più usata.
- Chi cade: caduta, a terra e rialzata ora si fondono invece di cambiare ripresa su un fotogramma.
- Quando il gioco mostra un fotogramma registrato (replay, miniatura dell'album, foto di un momento perso) la memoria dei personaggi viene messa da parte e ripresa al ritorno, così la diretta non riparte con uno scatto.

Risultato su 60 secondi di gioco: salti oltre soglia da 42 a 9 ogni mille campioni nella pallavolo, da 54 a 11 nel basket; il salto più grande passa da 1,5 m a meno di 0,35 m (quel che resta sono movimenti veloci veri: l'appoggio del piede, la frustata del braccio). Vale per tutti gli sport con personaggi a piedi, non solo per quei due.

## Gesti nuovi fatti in Blender

`scripts/blender/clips.py`, `npm run clips`. Catalogo animazioni 6.

- Pallavolo: bagher (basso sulle gambe, braccia unite), alzata (mani sopra la fronte, spinta fino in punta di piedi), muro (due braccia tese sopra la rete), battuta in salto. La schiacciata c'era già.
- Basket: schiacciata a canestro a due mani, passaggio dal petto, ricezione del passaggio. Il tiro in sospensione c'era già.
- Le mani stringono la palla: unite sotto la palla nel bagher, ai lati nell'alzata e nel tiro (`TOUCH` in `characters.ts`, `grip` = mezza distanza fra le mani).
- Basket: la mano dal lato della palla accompagna il palleggio invece di oscillare con la corsa.
- Pallavolo: la palla in attesa della battuta sta davanti al corpo, non dentro.

## Abbigliamento modellato in Blender

`scripts/blender/gear.py`, `npm run gear` (`-- --preview` per le anteprime in `artifacts/gear/preview`) → `src/assets/characters/gear-tee.glb` (123 kB). I capi sono ritagliati dal corpo e dai vestiti del modello in maglietta, quindi conservano i pesi dello scheletro e si piegano con braccia e gambe. Chi indossa cosa è in `src/render/gear.ts` (`outfitFor`).

- Basket: canotta senza maniche con le spalle nude (le maniche della maglietta, strette sul braccio e dipinte color pelle), calzini del colore della squadra, suole bianche; alcuni giocatori con il manicotto sul braccio di tiro o un polsino.
- Pallavolo: ginocchiere (bianche o nere), calzini della squadra, suole bianche.
- Tennis (uomini): polsini, calzini bianchi, suole bianche. Ciclismo: calzini bianchi e suole. Vela: suole.
- I pezzi piccoli sono fusi in una sola mesh per giocatore con il colore nei vertici: un disegno in più a testa (due nel basket, per le spalle).

## Verifiche e limiti

- `npm run build`, `check:characters`, `check:motion`, `check:volleyball`, `check:courts`, `check:basket-rules`, `check:clips`, `check:crowd`, `check:secrets`, `check:appearance`, `check:player-variety`, `check:tennis-looks`.
- I replay salvati prima (catalogo < 6) non vedono i gesti nuovi e tengono la vecchia corsa in diagonale; la sfumatura delle andature vale anche per loro.
- Non misurato su un telefono vero.
- Non fatto: abbigliamento per calciatori, golfisti, pugili e tenniste (modelli diversi: servirebbe un file di capi per ciascuno); fascia per capelli (spunterebbe dai capelli); battuta con lancio di palla lungo come nel tennis; palleggio fra le gambe e cambi di mano.
- Strumenti nuovi in `artifacts/` (non versionati): `jerk-probe.mjs` (misura degli scatti, con traccia dei casi peggiori), `portrait.mjs` (ritratti dei giocatori).
