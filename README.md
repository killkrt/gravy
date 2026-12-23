# Gravy

Sandbox gravitazionale 2D per browser: ogni corpo è fatto di granelli tenuti insieme solo dalla propria gravità.

- `npm start` avvia un server locale su http://localhost:5178
- `npm run build` aggiorna in `index.html` la versione di script e stile (da fare prima di pubblicare, altrimenti la cache può servire file vecchi) e crea `dist/gravy.html`, un file unico apribile con un doppio clic
- `npm test` controlla traduzioni, stabilità, conservazione del momento angolare, tagli, esplosioni, luce e code delle comete, scenari e tempi

In italiano e in inglese: all'inizio segue la lingua del browser, poi si cambia con il pulsante nella scelta dello scenario o con il tasto L.

## Struttura

| File | Contenuto |
| --- | --- |
| `src/physics.js` | gravità Barnes-Hut, contatti PBD con attrito e calore, corpi come componenti connesse, luce delle stelle (calore, ombre, ghiaccio che sublima), azioni |
| `src/scenes.js` | tipi di massa e scenari |
| `src/shaders.js` | radiance cascades, onde gravitazionali, granelli, lente dei buchi neri, bloom, tono |
| `src/renderer.js` | catena di rendering WebGL 2 |
| `src/ripple.js` | onde gravitazionali nel sottofondo: intonazione piegata e basso frattale, guidati dal campo in vista |
| `src/ambience.js` | sottofondo generativo: bordone, vento e una voce per ciascun corpo grande, modulata dalla sua orbita |
| `src/i18n.js` | versione inglese dei testi (l'italiano, scritto nel codice, fa da chiave) e cambio di lingua |
| `src/audio.js` | effetti sonori sintetizzati con Web Audio |
| `src/main.js` | ciclo, strumenti, interfaccia, scelta iniziale dello scenario |

Unità: G = 1; una "Terra" vale 1e6 di massa e 10 unità al secondo valgono 1 km/s.
