# Frame It — Android / Expo EAS

Il progetto web rimane Vite/Three.js nella radice. `mobile/` contiene un'app Expo SDK 57 con React Native WebView che include il gioco offline nel bundle: non carica un sito esterno. Package name richiesto da Google Play: `com.frameitnow`. Progetto EAS: `@rembardino/frame-it`, ID `f7b9a919-96e9-48db-86db-bb866c41ff62`.

Icona usata: `public/icons/frame-it-icon-concept-v3-action.png`. Orientamento landscape; camera/microfono e accesso ai file non richiesti. Salvataggi nel localStorage della WebView con origine stabile. Cambio sport e Rigioca usano un ponte con il contenitore, non URL remoti. App in background: simulazione sospesa. Giroscopio opzionale, AdMob/UMP attivi con gli ID Frame It, avviso Google Play In-App Updates. Nessun acquisto in-app. Configurazione in [mobile-services.md](mobile-services.md).

Il plugin `mobile/plugins/withOptionalLandscape.js` dichiara `android.hardware.screen.landscape` con `android:required="false"`: Google Play non deve trasformare l'orientamento dell'attività in un requisito hardware di installazione. Verifica la catena Expo con `npm run check:android-features` e il manifest finale con `node scripts/check-android-features.mjs artifacts/NOME.aab` prima di caricare il pacchetto su Play Console. Riferimento: [funzionalità dello schermo Android](https://developer.android.com/guide/topics/manifest/uses-feature-element#screen-hw-features).

Lingua predefinita inglese, selettore English / Italiano / Español / Français / Deutsch nella schermata iniziale. Preferenza persistente nella WebView; il ponte permette di cambiare lingua offline e traduce anche i messaggi di recupero Android. Nessun caricamento remoto di traduzioni. Controllo deterministico: `npm run check:i18n` nella radice.

## Riprodurre la build

1. Nella radice: `npm ci`, `npm run check`, `npm run build`.
2. Dentro `mobile/`: `npm ci`, `npm run bundle:game`, `npx expo install --check`, `npx expo-doctor`.
3. Verificare il bundle: `npx expo export --platform android`.
4. Verificare accesso e progetto: `npx eas-cli@24.11.0 whoami`, `npx eas-cli@24.11.0 project:info`.
5. AAB: `npm run build:aab`. Profilo `production`, versione app 1.0.18, versionCode incrementato da EAS, firma gestita da EAS.
6. APK installabile per prove su dispositivo: `npx eas-cli@24.11.0 build --platform android --profile preview`.

`scripts/bundle-mobile.mjs` compila il gioco in IIFE e inserisce CSS e JS nell'HTML. Il risultato è `mobile/generated/game.js`, rigenerabile e ignorato da Git. L'hook EAS `eas-build-post-install` installa le dipendenze web dal lockfile e rigenera il gioco sul server prima del bundle nativo.

`.easignore` limita l'archivio cloud a codice, asset preparati, configurazione e script di build; esclude modelli sorgente, dipendenze installate e diagnostica locale, che avevano portato l'upload a oltre 500 MB.

Un AAB non è un APK installabile direttamente: va distribuito tramite Google Play o strumenti per app bundle. Questa operazione crea il file, non invia automaticamente l'app allo store.

Monitor e download: dalla radice `node scripts/watch-aab.mjs BUILD_UUID`. Controlla il progetto e il package attesi, salva lo stato in `artifacts/eas-build-BUILD_UUID.json` e scarica l'AAB a build conclusa senza sovrascrivere file diversi. Verifica la firma con `jarsigner` se disponibile e registra SHA-256. Usa la sessione Expo locale senza salvarne le credenziali nel repository.

## Verifiche locali eseguite

- Test simulazione: tutti e otto gli sport passano.
- Build web passa.
- Test delle traduzioni: 735 chiavi in cinque lingue, copertura dei cinque sport, tutorial, allenamento camera, messaggi composti della regia, HUD, album, riepilogo e ponte lingua passano. Inglese predefinito e precedenza URL/preferenza salvata verificati.
- Bundle HTML offline provato in browser con viewport mobile: avvio e rendering di ogni sport, ponte cambio sport, pausa/ripresa e conservazione localStorage passano.
- Gesti touch reali emulati via CDP: pulsante zoom, riepilogo fine partita e ponte Rigioca passano. Una partita chiusa senza punti non crea un nuovo record, come previsto dal gioco.
- Export Android Metro/Hermes passa.
- Dipendenze allineate a SDK 57 (`expo install --check`). Dopo l’integrazione AdMob, Expo Doctor passa 20/21 controlli: l’unico avviso riguarda `@expo/config-plugins`, dipendenza diretta necessaria al plugin AdMob 16.3.4 che importa quel pacchetto invece di `expo/config-plugins`, come già documentato in FF.
- Prebuild Android passa; applicationId `com.frameitnow`, landscape e rimozione di camera/microfono/storage verificati nel progetto generato. Per mantenere `mobile/` gestito da CNG, la copia locale generata per controllo è conservata in `artifacts/android-prebuild-check`, non in `mobile/android`.

Queste verifiche non sostituiscono una prova su telefono Android reale della WebView, dei gesti e delle prestazioni. Ora è disponibile un emulatore Android in WSL; la regressione della schermata blu della 1.0.15 e i controlli del nuovo caricamento sono documentati in [android-startup.md](android-startup.md).

Il controllo del 14 dicembre 2026 con `npm audit` segnala 3 voci moderate nella catena `minimatch` → `@expo/fingerprint` → `expo`. Gli aggiornamenti compatibili hanno eliminato le segnalazioni high e critical. Non è stato applicato `npm audit fix --force`: propone un downgrade di Expo incompatibile con l'SDK selezionato.

## Verifica della release 1.0.18 — 14 dicembre 2026

Passano tutte le 31 verifiche della sessione: i 28 script `check` / `check:*` di `package.json`, il controllo TypeScript, la build web e la generazione del bundle mobile offline. Gli esiti e i log sono conservati localmente in `artifacts/release-2026-12-14/`.

Le prove coprono simulazioni e personaggi degli otto sport, percorsi del ciclismo, regole del basket, animazioni, abbigliamento, animali, tutorial e allenamento camera, lingue, servizi nativi simulati, caricamento offline e salvataggi, layout e comandi touch, giroscopio, carriera, clip, audio, pubblico, scene segrete e difficoltà. I test grafici conclusivi usano Chromium 153 con accelerazione Direct3D11 sulla GPU Intel locale; i primi timeout del browser sono stati ripetuti con questa configurazione. Il controllo del fiume ora verifica la geometria e il budget della mappa d'ambiente precalcolata introdotta dalla grafica di dicembre.

`expo install --check` e l'export Android Metro/Hermes passano con Expo 57.0.34 ed expo-constants 57.0.25. Expo Doctor mantiene il solo avviso documentato sulla dipendenza diretta `@expo/config-plugins`. Le prestazioni su un telefono fisico restano da verificare.

## Fonti

- [EAS: prima build](https://docs.expo.dev/build/setup/)
- [EAS: AAB e APK](https://docs.expo.dev/build-reference/apk/)
- [Expo: versioni SDK](https://docs.expo.dev/versions/latest/)
- [Expo: WebView](https://docs.expo.dev/versions/latest/sdk/webview/)
