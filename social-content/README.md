# La fabbrica dei video di Frame It

Produce video verticali pronti per TikTok, Instagram Reels e YouTube Shorts partendo dal gioco vero: registra le partite, le monta, aggiunge voce, musica, grafica 3D, sottotitoli, copertina e testi, e controlla la qualità del risultato. Campagna: **ONE DAY. ONE GAME FEATURE.**

Niente viene pubblicato: ogni video resta in `output/` come bozza, in attesa della tua approvazione.

## Dove trovare i video

`output/day-001/`, `day-002/`... In ogni cartella:

| File | A cosa serve |
|---|---|
| `video.mp4` | il video, 1080×1920, 60 fps, con audio |
| `thumbnail.png` | la copertina |
| `caption-tiktok.txt`, `caption-instagram.txt`, `caption-youtube.txt` | il testo da incollare, in inglese e in italiano |
| `hashtags.txt` | gli hashtag |
| `subtitles.srt`, `subtitles.it.srt` | sottotitoli da caricare (inglese e italiano) |
| `storyboard.md` | scene, tempi, testi e voce |
| `metadata.json` | scheda del video, con diritti e versione del gioco |
| `quality-report.json` | esito del controllo qualità |
| `source/` | file di lavoro: montaggio, voce, provino a fotogrammi |

## Comandi

Da questa cartella (`social-content`):

| Comando | Cosa fa |
|---|---|
| `npm run setup` | prepara il computer (solo la prima volta) |
| `npm run generate-video -- --day 1` | crea il video del giorno 1 |
| `npm run generate-video -- --feature "golf drone"` | crea il video che mostra quella funzione |
| `npm run regenerate-video -- --day 1 --record` | lo rifà da zero, registrando di nuovo il gioco |
| `npm run generate-batch -- --days 7` | crea i primi 7 giorni (salta quelli già finiti) |
| `npm run generate-batch -- --days 30` | crea i primi 30 |
| `npm run generate-daily-content` | crea il prossimo giorno che manca |
| `npm run preview-video -- --day 8` | provino a fotogrammi in un paio di minuti, prima del montaggio vero |
| `npm run detect-new-features` | cerca nel codice eventi, sport e oggetti nuovi e li mette in coda |
| `npm run analyze-game` | confronta l'inventario delle funzioni con il gioco |
| `npm run ideas` | funzioni forti che il calendario usa poco |
| `npm run calendar` | controlla i 90 giorni e riscrive `calendar.md` e `calendar.csv` |
| `npm run storyboard -- --day 12` | mostra lo storyboard di un giorno |
| `npm run record -- --shot calcio-gol --still` | provino di una ripresa (senza `--still` la registra) |
| `npm run blender -- --element logo` | rifà un elemento 3D |
| `npm run texts -- --day 1` | rifà solo copertina, testi, sottotitoli e scheda |
| `npm run quality -- --day 1` | ripete il controllo qualità |
| `npm run analytics -- --import analytics/template.csv` | importa i numeri delle app e scrive il resoconto |
| `npm run status` | cosa è finito e cosa manca |
| `npm test` | controlli rapidi sulla logica |

## Come funziona

1. **Gioco.** La fabbrica usa una copia del gioco alla versione scritta in `config/factory.json` (`gameRef`), mai i file su cui stai lavorando. Il codice del gioco non viene toccato.
2. **Riprese** (`config/shots.mjs`, `automation/record.mjs`, `automation/stage.js`). Il gioco gira in Chrome con un orologio finto: ogni fotogramma è perfetto anche su un computer lento. La partita si ripete sempre uguale (seme fisso), quindi una ripresa si può rifare. Un robot tiene la camera con i comandi del giocatore; le inquadrature senza interfaccia usano la posizione di un drone ideale. Il gioco si gioca in orizzontale: nel telefono 3D si vede com'è davvero, mentre le riprese a tutto schermo e i menù girano in una finestra verticale, con gli stessi comandi e la stessa grafica. L'audio è quello vero del gioco.
3. **Storyboard** (`editorial-calendar/days-*.mjs`, `templates/formats.mjs`). Un giorno dice parole e riprese; il modello decide ritmo, transizioni e grafica.
4. **Voce** (`automation/voice.py`). Kokoro, gratuita e sul tuo computer: nessun dato esce.
5. **Musica ed effetti** (`automation/music.py`, `automation/sfx.py`). Sintetizzati su misura: i tagli cadono sul tempo e non ci sono diritti di terzi.
6. **Grafica 3D** (`blender/`, `motion-graphics/3d/`). Telefono, logo, stelle, diaframma, drone, telecamera, palloni. Quando un oggetto 3D vola sopra il gioco compare la scritta "3D graphic, not gameplay".
7. **Montaggio** (`motion-graphics/`, `automation/render.mjs`, `automation/mix.py`).
8. **Controllo qualità** (`automation/qa.py`). Formato, volume, fotogrammi neri o fermi, testi dentro le aree libere dalle icone delle app, sovrapposizioni, sottotitoli, dati personali, versione del gioco.

I voti e le stelle che si vedono nei video sono quelli dati dal gioco a quella ripresa.

## Dopo un aggiornamento del gioco

Quando esce una versione nuova sul Play Store:

1. in `config/factory.json` scrivi il commit della versione in `gameRef` e il numero in `gameVersion`;
2. `npm run detect-new-features -- --since <commit vecchio>`: le novità finiscono in `editorial-calendar/queue.json` con una bozza di storyboard;
3. `npm run analyze-game`, poi `npm run generate-batch -- --days 7 --force --record` per rifare i video con la grafica nuova.

Una funzione che è nel codice ma non ancora nella versione pubblicata non può essere filmata: la fabbrica si ferma e lo dice. La vela, nascosta nel gioco, è vietata nei testi.

## Numeri dopo la pubblicazione

Compila `analytics/template.csv` con i numeri delle app (una riga per video e per app) e importalo. I numeri che mancano restano vuoti: il resoconto scrive "no data" e non stima niente. Per un test A/B aggiungi `variants: { b: { head: [...], vo: [...] } }` al giorno e lancia `npm run generate-video -- --day 1 --variant b`: cambia solo l'inizio, così la differenza ha una sola causa.

## Spazio su disco

Dipendenze, modello della voce e copia del gioco stanno in `%LOCALAPPDATA%\frame-it-factory` (circa 600 MB), fuori da OneDrive. Le riprese in `gameplay-recordings/` pesano circa 20 MB l'una e si possono cancellare: vengono rifatte da sole quando servono.

## Scrivere giorni nuovi

Le regole di stile e i fatti verificati sono in `agents/copywriter.md`; i modelli, con le parti che richiedono, in `templates/formats.mjs`; un esempio in `editorial-calendar/days-008-010.mjs`. Dopo ogni modifica: `npm run calendar`.
