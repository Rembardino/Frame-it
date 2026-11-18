# Android: schermata blu all'apertura

Segnalazione: aggiornamento store, schermata blu prima del menu su più telefoni.

## Riproduzione e diagnosi

- AAB 1.0.14, versionCode 18: il menu compare nell'emulatore Android 15 / WebView 124.
- AAB 1.0.15, versionCode 19: compare solo lo sfondo nativo con il banner. La WebView ha origine `https://frameit.local`, documento di 100 caratteri, nessuno script e nessun canvas.
- L'HTML esatto estratto dall'AAB passa da 13.567.725 a 19.198.404 byte. Entrambi i documenti funzionano nel browser desktop, perciò il vecchio test web non rilevava la regressione.
- Inserendo lo stesso HTML 1.0.15 nel documento già aperto della WebView tramite DevTools, il menu e i canvas compaiono. Il guasto precede l'esecuzione del gioco ed è riproducibile nel trasferimento del grande `source.html` al caricamento iniziale. Non è stata determinata una soglia universale di dimensione.

Gli AAB originali non sono stati modificati. Gli APK di confronto sono copie firmate con una chiave di debug per un emulatore dedicato; non sono pacchetti da pubblicare.

## Correzione

`mobile/services/gameLoader.js` carica un piccolo documento iniziale e invia l'HTML offline in blocchi di 64 Ki caratteri tramite `injectJavaScript`. Ogni blocco viene confermato dal documento prima del successivo. Il documento completo viene ricomposto nella WebView e aperto senza una grande proprietà HTML nativa. L'origine HTTPS e i salvataggi rimangono gli stessi.

Il gioco invia `game-ready` dopo il caricamento dei modelli e il primo rendering. `onLoadEnd` non rimuove più il caricamento: Android lo emetteva anche con il documento vuoto. Errori JavaScript, promise rifiutate, errori WebView, uscita del renderer e timeout portano a Riprova. Il timeout si sospende in background; sessioni precedenti non possono completare o far fallire un nuovo caricamento.

La schermata nativa usa coordinate assolute esplicite: `StyleSheet.absoluteFillObject` non è presente in React Native 0.86.3 e lasciava il pannello di caricamento nel flusso verticale.

## Controlli ripetibili

```powershell
npm run check:startup
npm run check:native
npm run check:i18n
node node_modules/typescript/bin/tsc --noEmit
cd mobile
node node_modules/expo/bin/cli export --platform android
```

Il primo comando verifica trasferimento di un documento più grande di quello pubblicato, conferme duplicate, Unicode, delimitatori HTML, sessioni obsolete, timeout, background e recupero. Prova poi il gioco completo nel browser tramite lo stesso bootstrap: menu, canvas, lingua salvata, cambio sport e conservazione dei dati nell'origine originale, senza richieste di asset esterni.

Le prove native sono conservate localmente in `artifacts/store-startup/`: APK di confronto, schermate, log e APK diagnostico con il nuovo bundle Metro/Hermes inserito nello stesso contenitore Android. Questa prova non sostituisce la compilazione e la verifica di un nuovo AAB firmato prima della distribuzione sullo store.

Risultato del 18 novembre 2026: il nuovo bundle raggiunge `game-ready` nel contenitore Android di produzione, con menu, squadre, modelli e campo visibili. Il cambio English → Italiano passa attraverso il ponte nativo, crea una nuova sessione e raggiunge nuovamente `game-ready`; il documento mantiene origine, preferenza linguistica e dato di prova salvato. Schermate: `candidate-ready-en.png` e `candidate-ready-it.png`.

Emulatore dedicato `frameit_startup_api35`, Android 15 / API 35, WebView 124, SwiftShader, viewport 960×540. La compilazione a freddo in rendering software richiede oltre un minuto: il limite di inattività dell'avvio è di 120 secondi e viene rinnovato durante il trasferimento. Le prestazioni su telefono fisico restano da verificare.
