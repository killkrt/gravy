// Lingue: nel codice e nella pagina i testi sono in italiano e fanno da chiave; qui c'è la versione inglese.
export const EN = {
  // pagina
  'Gravy, mondi di granelli': 'Gravy, worlds of grains',
  'Simulazione gravitazionale': 'Gravity simulation',
  'Scegli lo scenario (S)': 'Choose a scene (S)',
  'Vista': 'View',
  "Annulla l'ultima azione (Z)": 'Undo the last action (Z)', 'Annulla': 'Undo',
  'Ricomincia lo scenario (R)': 'Restart the scene (R)', 'Ricomincia': 'Restart',
  'Griglia dello spazio-tempo (G)': 'Spacetime grid (G)', 'Griglia dello spazio-tempo': 'Spacetime grid',
  'Scie delle orbite (T)': 'Orbit trails (T)', 'Scie delle orbite': 'Orbit trails',
  'Forze sui corpi (V)': 'Forces on bodies (V)', 'Forze sui corpi': 'Forces on bodies',
  'Modalità IDM (I)': 'IDM mode (I)', 'Modalità IDM': 'IDM mode',
  'Suoni (M)': 'Sound (M)', 'Suoni': 'Sound',
  'Comandi (H)': 'Controls (H)', 'Comandi': 'Controls',
  'Mondi di granelli, tenuti insieme solo dalla gravità. Scegli da dove cominciare.': 'Worlds made of grains, held together by gravity alone. Choose where to begin.',
  'Chiudi': 'Close', 'Chiudi (Esc)': 'Close (Esc)',
  'Corpo selezionato': 'Selected body', 'Deseleziona': 'Deselect',
  'Massa': 'Mass', 'Velocità': 'Speed', 'Direzione': 'Direction',
  'In orbita': 'Orbit', 'Ferma': 'Stop', 'Segui': 'Follow', 'Spezza': 'Split', 'Anelli': 'Rings', 'Aggiunge un anello di polvere, ogni volta più esterno': 'Adds a dust ring, farther out each time', 'Esplodi': 'Explode', 'Elimina': 'Delete',
  'Pausa': 'Pause', 'Pausa (spazio)': 'Pause (space)', 'Riprendi': 'Resume', 'Velocità del tempo': 'Time speed', 'Strumenti': 'Tools',
  'Serve WebGL 2': 'WebGL 2 required',
  "Questo browser non offre WebGL 2 con texture in virgola mobile. Prova una versione recente di Chrome, Edge, Firefox o Safari, con l'accelerazione grafica attiva.": 'This browser does not provide WebGL 2 with floating-point textures. Try a recent version of Chrome, Edge, Firefox or Safari with graphics acceleration turned on.',

  // strumenti
  'Seleziona': 'Select', 'Crea': 'Create', 'Taglia': 'Slice',
  'Seleziona (1)': 'Select (1)', 'Crea (2)': 'Create (2)', 'Taglia (3)': 'Slice (3)', 'Esplodi (4)': 'Explode (4)',
  'Orbita': 'Orbit', 'Un clic senza trascinare lancia il corpo in orbita circolare': 'A click without dragging launches the body into a circular orbit',
  'Tocca un corpo: l’onda d’urto parte da quel punto.': 'Tap a body: the shock wave starts from that point.',
  'Spruzza': 'Spray', 'Spruzza (5)': 'Spray (5)', 'Polvere': 'Dust', 'Roccia': 'Rock', 'Ghiaccio': 'Ice', 'Larghezza': 'Width', 'Densità': 'Density',
  'Ogni granello parte in orbita circolare attorno al corpo dominante': 'Each grain starts in a circular orbit around the dominant body',
  'Traccia una linea attraverso uno o più corpi.': 'Draw a line through one or more bodies.',
  'Potenza': 'Power', 'Spinta': 'Push',

  // comandi
  'Trascina il vuoto': 'Drag empty space', 'sposta la vista': 'moves the view',
  'Rotella o pizzico': 'Wheel or pinch', 'zoom': 'zooms',
  'Tasto destro': 'Right button', 'sposta la vista con ogni strumento': 'moves the view with any tool',
  'Trascina un corpo': 'Drag a body', 'lo riposiziona': 'repositions it',
  'Trascina la freccia': 'Drag the arrow', 'cambia il vettore velocità': 'changes the velocity vector',
  'Spazio': 'Space', 'pausa': 'pauses',
  'Virgola, punto': 'Comma, period', 'rallenta, accelera': 'slows down, speeds up',
  'strumenti': 'tools', 'segue il corpo selezionato': 'follows the selected body',
  'Canc': 'Delete', 'elimina': 'deletes', 'annulla': 'undoes', 'ricomincia': 'restarts',
  'griglia, scie, forze sui corpi': 'grid, trails, forces on bodies',
  'suoni: tutti, solo effetti, nessuno': 'sound: all, effects only, off',
  'modalità IDM: i corpi suonano, forze, calore e onde trasformano il suono': 'IDM mode: bodies play; forces, heat and waves transform the sound',
  'scenari': 'scenes', 'passa all’inglese': 'switches to Italian', 'nasconde i pannelli': 'hides the panels',

  // messaggi
  'Frecce azzurre: l’attrazione di ogni altro corpo. Freccia arancione: la risultante.': 'Blue arrows: the pull of each other body. Orange arrow: the net force.',
  'Suoni: sottofondo ed effetti': 'Sound: ambience and effects', 'Suoni: solo effetti': 'Sound: effects only', 'Suoni: spenti': 'Sound: off', 'Suoni: IDM, la suonano i corpi': 'Sound: IDM, played by the bodies',
  'Lingua: italiano.': 'Language: English.',
  'Qui non c’è nessun corpo attorno a cui orbitare.': 'There is no body here to orbit around.',
  '{a} ora orbita attorno a {b}.': '{a} now orbits {b}.',
  'Un buco nero non si spezza.': 'A black hole cannot be split.',
  '{a} è troppo piccolo per avere anelli.': '{a} is too small to have rings.',
  '{a} ha già tutti gli anelli che può avere.': '{a} already has all the rings it can have.',
  '{b} è vicino: la sua marea disperderà presto l’anello di {a}.': '{b} is close: its tide will soon scatter the ring of {a}.',
  'La linea non ha attraversato nessun corpo.': 'The line did not cross any body.',
  'Limite di {n} granelli raggiunto: elimina qualcosa o riduci la massa.': 'Limit of {n} grains reached: delete something or reduce the mass.',
  'Troppo vicino al bordo dello spazio simulato.': 'Too close to the edge of the simulated space.',
  'orbita {a}': 'orbits {a}',
  '{n} Terre': '{n} Earths',
  '{a}, {n} granelli': '{a}, {n} grains',
  '{n} granelli, {f} fps': '{n} grains, {f} fps',
  ', tempo reale {v}×': ', actual speed {v}×',

  // corpi
  'Asteroide': 'Asteroid', 'Cometa': 'Comet', 'Roccioso': 'Rocky', 'Oceanico': 'Ocean', 'Gigante': 'Giant',
  'Stella': 'Star', 'Stella azzurra': 'Blue star', 'Buco nero': 'Black hole', 'Quasar': 'Quasar',
  'Brace stellare': 'Stellar ember', 'Pianeta': 'Planet', 'Luna': 'Moon',
  'Alba': 'Dawn', 'Resto di Vega': 'Vega remnant', 'Erebo': 'Erebus', 'Notte': 'Night',
  'Talia': 'Thalia', 'Eufrosine': 'Euphrosyne', 'Lira': 'Lyra', 'Giove': 'Jupiter', 'Saturno': 'Saturn',
  'Straniero': 'Stranger', 'Talassa': 'Thalassa', 'Errante': 'Wanderer',

  // scenari
  'Sistema': 'System', 'Una stella, quattro pianeti, una fascia di asteroidi.': 'One star, four planets, an asteroid belt.',
  'Limite di Roche': 'Roche limit', 'Una luna scende troppo vicino al gigante e la marea la sbriciola in un anello.': 'A moon drifts too close to the giant, and the tide crumbles it into a ring.',
  'Impatto': 'Impact', 'Due mondi in rotta di collisione radente.': 'Two worlds on a grazing collision course.',
  'Valzer': 'Waltz', 'Due stelle quasi a contatto si scambiano materia mentre danzano.': 'Two stars, almost touching, trade matter as they dance.',
  'Orizzonte': 'Horizon', 'Una stella sfiora un buco nero e viene srotolata in un filo di luce.': 'A star skims past a black hole and is unspooled into a thread of light.',
  'Galassie': 'Galaxies', 'Due galassie si sfiorano: la marea ne strappa bracci e ponti di stelle.': 'Two galaxies brush past each other: the tide tears out arms and bridges of stars.',
  'Genesi': 'Genesis', 'Un disco di ghiaia attorno a una giovane stella: guarda nascere i pianeti.': 'A disc of gravel around a young star: watch the planets being born.',
  'Supernova': 'Supernova', 'La stella azzurra ha i secondi contati. I suoi pianeti anche.': 'The blue star has only seconds left. So do its planets.',
  'Abbraccio': 'Embrace', 'Due buchi neri spiraleggiano fino a fondersi, scuotendo lo spazio.': 'Two black holes spiral in until they merge, shaking space itself.',
  'Otto': 'Figure eight', 'Tre stelle uguali si inseguono lungo un otto: una coreografia esatta, e fragile.': 'Three equal stars chase each other along a figure eight: an exact, fragile choreography.',
  'Carillon': 'Music box', 'Cinque pianeti, ognuno con l’anno doppio del precedente. Ascoltali: ciascuno è una nota.': 'Five planets, each with a year twice as long as the one before. Listen: each one is a note.',
  'Filo di perle': 'String of pearls', 'Una cometa spezzata cade sul gigante, un frammento dopo l’altro.': 'A shattered comet falls onto the giant, one fragment after another.',
  'L’intruso': 'The intruder', 'Un buco nero vagante attraversa un sistema tranquillo.': 'A wandering black hole passes through a quiet system.',
  'Girandola': 'Pinwheel', 'Trentasei comete a spirale convergono su un mondo d’acqua.': 'Thirty-six comets spiral in on a water world.',
  'Signore degli anelli': 'Lord of the rings', 'Un pianeta errante sta per attraversare gli anelli.': 'A wandering planet is about to cross the rings.',
  'Chiome': 'Comet tails', 'Tre comete si tuffano verso la stella: la luce ne scioglie il ghiaccio e ne soffia via la coda.': 'Three comets dive toward the star: its light melts their ice and blows it back into a tail.',
  'Vuoto': 'Void', 'Spazio libero. Comincia tu.': 'Open space. You begin.',
};

let current = 'it';
const live = [];                        // testi fissi della pagina, da riscrivere a ogni cambio
export const lang = () => current;
export const locale = () => current === 'en' ? 'en-US' : 'it-IT';
export const tr = (s, vars) => {
  const r = current === 'en' ? EN[s] ?? s : s;
  return vars ? r.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : r;
};

// Prende in carico i testi fissi sotto root, che devono essere ancora in italiano.
export function localize(root) {
  const add = (s, write) => {
    const key = s.trim(); if (!Object.hasOwn(EN, key)) return;
    const put = () => write(s.replace(key, () => tr(key))); live.push(put); put();
  };
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) { const n = texts.currentNode; add(n.data, v => { n.data = v; }); }
  for (const el of root.querySelectorAll('[title],[aria-label]')) for (const a of ['title', 'aria-label']) if (el.hasAttribute(a)) add(el.getAttribute(a), v => el.setAttribute(a, v));
}
export function setLang(l) { current = l; document.documentElement.lang = l; for (const put of live) put(); }
