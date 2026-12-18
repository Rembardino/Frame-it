# Animali del golf

La lepre corre a balzi e si siede quando si ferma. Lo stormo di rondini usa una sola chiamata di disegno, con il battito delle ali calcolato nello shader. Per rigenerare entrambi i modelli con Blender 5.3 eseguire `npm run animals:model -- rabbit birds`.

Il primo cervo del gruppo conserva il palco. Le femmine sono più piccole e usano solo la parte della geometria senza corna. Il passo e la fuga dipendono dalla distanza percorsa, anche nel ciclismo. Le anatre passano dal nuoto al decollo e al volo con le zampe raccolte. Il materiale ritaglia il contorno delle remiganti.

Per rigenerare anatra e cervo, estrarre `duck-animation.zip` in `artifacts/golf-animals/duck` e lo ZIP annidato `source/source.zip` di `deer-realistic-3d-model-demo-free.zip` in `artifacts/golf-animals/deer`. Ciascuna cartella deve contenere `source/` e `textures/`. Eseguire `node scripts/prepare-golf-animals.mjs`. La conversione finale in `scripts/prepare-deer.mjs` salda i vertici, unifica le texture e adatta lo scheletro alla corsa.

`npm run check:animals` controlla dimensioni, animazioni, salti del replay, frequenza delle falcate e scorrimento delle zampe. Immagini e misure sono in `artifacts/animals/review/`.
