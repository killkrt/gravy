# Gravy

Sandbox gravitazionale 2D per browser: ogni corpo è fatto di granelli tenuti insieme solo dalla propria gravità.

- `npm start` avvia un server locale su http://localhost:5178
- `npm run build` aggiorna in `index.html` la versione di script e stile (da fare prima di pubblicare, altrimenti la cache può servire file vecchi) e crea `dist/gravy.html`, un file unico apribile con un doppio clic
- `npm test` controlla traduzioni, partitura IDM, stabilità, conservazione del momento angolare, tagli, esplosioni, luce e code delle comete, getti dei buchi neri, granelli spruzzati e anelli, scenari e tempi

In italiano e in inglese: all'inizio segue la lingua del browser, poi si cambia con il pulsante nella scelta dello scenario o con il tasto L.

## Getti dei buchi neri

Un buco nero che divora in fretta diventa un quasar: spara due fasci di plasma opposti, tanto più forti quanto più mangia. Si vede in Orizzonte e in Supernova, o lanciandogli contro una stella. I fasci spingono e scaldano la faccia esposta di ciò che incontrano, chi sta dietro un pianeta è al riparo, e illuminano la scena. Quando il pasto finisce si staccano e si spengono. La polvere degli anelli, da sola, pesa troppo poco per accenderli.

## Modalità IDM

Il pulsante con le barre, o il tasto I, sostituisce sottofondo ed effetti con una trama scura suonata dai corpi, senza batteria: il passo si sente solo dall'intreccio delle frasi. Il resto dell'audio non cambia, e lo stesso comando lo riporta.

| Nella simulazione | Nel suono |
| --- | --- |
| corpo più massiccio | basso lungo e sub-bass, che pulsano di più quanto più pesa |
| stelle | accordi |
| ogni corpo | una nuvola di granelli sonori che mormora sempre, e una frase tutta sua, di lunghezza diversa dalle altre |
| massa | nota |
| composizione | materia dei granelli: ancia, metallo, vetro, coro o gola, mescolate in proporzione |
| raggio | durata dei granelli e larghezza stereo |
| velocità | brillantezza |
| rotazione e angolo d'orbita | punto della materia da cui si pescano i granelli |
| avvicinarsi, allontanarsi | intonazione che sale, oppure scende con i granelli al contrario |
| orbita | fa ruotare la frase; ogni sedicesimo di giro suona un accento e ne cambia una nota |
| orbita del secondo corpo per massa | armonia |
| forza di attrazione | frase e granelli più fitti, alcuni dei quali prendono la nota di chi attrae |
| calore | granelli sparpagliati e scordati, riduzione di bit |
| onde gravitazionali | una gola: basso grosso e ringhiante, che cambia vocale seguendo il campo. Ha armoniche che anche un telefono riproduce, e un sub per cuffie e subwoofer |
| urti violenti fra granelli, frammenti che cadono | sassi: manciate di granelli duri, più gravi quanto più grosso è l'urto. Se continuano ci si abitua: si scuriscono e si fondono in un fruscio di ghiaia lontana, poi una pausa li riporta in primo piano |
| scontri fra corpi grandi | uno squarcio, con macerie che ricadono |
| materia inghiottita | toni che sprofondano |
| getti dei buchi neri | la gola tenuta aperta: granelli tanto più fitti e acuti quanto più il pasto è abbondante |
| esplosioni e fusioni | uno squarcio copre tutto; le frasi tacciono e una marea le riporta |
| velocità del tempo | tempo del brano, da 16 a 132 battiti al minuto; in pausa tace |

## Struttura

| File | Contenuto |
| --- | --- |
| `src/physics.js` | gravità Barnes-Hut, contatti PBD con attrito e calore, corpi come componenti connesse, luce delle stelle (calore, ombre, ghiaccio che sublima), getti dei buchi neri, azioni |
| `src/scenes.js` | tipi di massa e scenari |
| `src/spray.js` | polvere, roccia e ghiaccio messi a mano: tratto dello strumento Spruzza e anelli dell'ispettore |
| `src/shaders.js` | radiance cascades, onde gravitazionali, granelli, getti e lente dei buchi neri, bloom, tono |
| `src/renderer.js` | catena di rendering WebGL 2 |
| `src/ripple.js` | onde gravitazionali nel sottofondo: intonazione piegata e basso frattale, guidati dal campo in vista |
| `src/ambience.js` | sottofondo generativo: bordone, vento e una voce per ciascun corpo grande, modulata dalla sua orbita |
| `src/grains.js` | sintesi granulare della modalità IDM: materie sonore e nuvole di granelli |
| `src/growl.js` | la gola delle onde gravitazionali nella modalità IDM |
| `src/sub.js` | sub-bass della modalità IDM, fra 28 e 62 Hz: una sola voce mono sotto basso, onde ed esplosioni |
| `src/score.js` | partitura della modalità IDM: dai corpi in scena alle note di ogni sedicesimo, e dalle proprietà di un corpo ai suoi granelli |
| `src/idm.js` | voci ed effetti della modalità IDM: basso, accordi, una pista per corpo, eventi e sala |
| `src/i18n.js` | versione inglese dei testi (l'italiano, scritto nel codice, fa da chiave) e cambio di lingua |
| `src/audio.js` | effetti sonori sintetizzati con Web Audio |
| `src/main.js` | ciclo, strumenti, interfaccia, scelta iniziale dello scenario |

Unità: G = 1; una "Terra" vale 1e6 di massa e 10 unità al secondo valgono 1 km/s.
