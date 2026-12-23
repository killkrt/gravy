# Gravy

Sandbox gravitazionale 2D per browser: ogni corpo è fatto di granelli tenuti insieme solo dalla propria gravità.

- `npm start` avvia un server locale su http://localhost:5178
- `npm run build` aggiorna in `index.html` la versione di script e stile (da fare prima di pubblicare, altrimenti la cache può servire file vecchi) e crea `dist/gravy.html`, un file unico apribile con un doppio clic
- `npm test` controlla traduzioni, partitura IDM, stabilità, conservazione del momento angolare, tagli, esplosioni, luce e code delle comete, granelli spruzzati e anelli, scenari e tempi

In italiano e in inglese: all'inizio segue la lingua del browser, poi si cambia con il pulsante nella scelta dello scenario o con il tasto L.

## Modalità IDM

Il pulsante con le barre, o il tasto I, sostituisce sottofondo ed effetti con un tappeto ritmico suonato dai corpi. Il resto dell'audio non cambia, e lo stesso comando lo riporta.

| Nella simulazione | Nel suono |
| --- | --- |
| corpo più massiccio | cassa e basso, più profondi quanto più pesa |
| stelle | accordi |
| pianeti, asteroidi, comete, buchi neri | una frase ciascuno, con timbro proprio e lunghezza diversa |
| orbita | fa ruotare la frase; ogni sedicesimo di giro suona un accento e ne cambia una nota |
| orbita del secondo corpo per massa | armonia |
| forza di attrazione | frase più fitta; la nota di chi attrae modula in frequenza la voce attratta |
| calore | riduzione di bit |
| onde gravitazionali | nastro che si stira, echi più lunghi, passi che balbettano |
| urti e materia inghiottita | polvere di colpi intonati |
| esplosioni e fusioni | il ritmo si ferma e rientra con una rullata |
| velocità del tempo | tempo del brano, da 23 a 184 battiti al minuto; in pausa tace |

## Struttura

| File | Contenuto |
| --- | --- |
| `src/physics.js` | gravità Barnes-Hut, contatti PBD con attrito e calore, corpi come componenti connesse, luce delle stelle (calore, ombre, ghiaccio che sublima), azioni |
| `src/scenes.js` | tipi di massa e scenari |
| `src/spray.js` | polvere, roccia e ghiaccio messi a mano: tratto dello strumento Spruzza e anelli dell'ispettore |
| `src/shaders.js` | radiance cascades, onde gravitazionali, granelli, lente dei buchi neri, bloom, tono |
| `src/renderer.js` | catena di rendering WebGL 2 |
| `src/ripple.js` | onde gravitazionali nel sottofondo: intonazione piegata e basso frattale, guidati dal campo in vista |
| `src/ambience.js` | sottofondo generativo: bordone, vento e una voce per ciascun corpo grande, modulata dalla sua orbita |
| `src/score.js` | partitura della modalità IDM: dai corpi in scena ai colpi di ogni sedicesimo |
| `src/idm.js` | voci ed effetti della modalità IDM: batteria, basso, accordi, una pista per corpo, nastro ed eco |
| `src/i18n.js` | versione inglese dei testi (l'italiano, scritto nel codice, fa da chiave) e cambio di lingua |
| `src/audio.js` | effetti sonori sintetizzati con Web Audio |
| `src/main.js` | ciclo, strumenti, interfaccia, scelta iniziale dello scenario |

Unità: G = 1; una "Terra" vale 1e6 di massa e 10 unità al secondo valgono 1 km/s.
