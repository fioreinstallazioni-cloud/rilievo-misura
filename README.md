# Rilievo misure — DF Fiore Installazioni

Scheda di rilievo misure da usare sul telefono dal cliente. Stessa grafica del sito dfcnc.it
(design system DF «Precision»: barra scura, tessere chiare, bottoni squadrati, Inter + Chakra Petch,
blu DF `#2F6FD0`).

## Cosa fa

- **Si apre anche senza linea.** Dopo la prima apertura con internet, l'app resta sul telefono
  (service worker): al cliente si apre anche in cantina o in campagna.
- **Salva da sola, sul telefono**, a ogni cosa che scrivi (IndexedDB: centinaia di foto, non 7 come prima).
- **Archivio dei rilievi**: «Nuovo» non cancella niente, i rilievi precedenti restano nell'archivio
  (icona in alto a destra) con il loro stato: *Bozza*, *In attesa di linea*, *Su Dropbox*, *Errore*.
- **Salva su Dropbox** manda direttamente nella cartella giusta:
  - `…/Commesse Installazioni 2026/Lead/<Cliente>/` per un nuovo cliente, oppure
  - `…/Commesse Installazioni 2026/<Commessa>/` per una commessa confermata;
  - dentro: `Rilievo_<Cliente>_<data>.pdf`, `dati_<Cliente>_<data>.json` e la cartella
    `Foto_<Cliente>_<data>/` con disegni e foto in JPG (si può spegnere dalle impostazioni).
  - **Senza linea** il rilievo va in coda e parte **da solo** appena torna internet
    (all'apertura dell'app, al ritorno della linea, ogni minuto; su Android anche ad app chiusa).
  - **Un secondo rilievo dello stesso cliente resta accanto al primo**: se quel nome c'è già prende `_2`, poi `_3`
    (vedi «Novità della 3.6.0»). Se rimandi un rilievo già salvato dopo averlo cambiato, l'app chiede se è una
    correzione o un altro rilievo: senza quella risposta non riscrive mai un file.
- **PDF** crea un vero file PDF (anche offline) da condividere su WhatsApp/email o salvare.
- Tasto «indietro» del telefono: chiude la finestra aperta invece di uscire dall'app.

## Novità della 3.8.0 e 3.8.1: guide tapparella per spessore

Davide, 01/12/2026: le guide non si chiamano per codice ma per spessore. Il campo «Guide tapparella» ora offre
«Guida da 58 (la solita)», «Guida da 35», «Guida da 88», «Guida da 79 con zanzariera» (nomi definitivi di Davide, 3.8.1), «Sì · modello da decidere»,
«Da decidere col cliente ?» e «No». La guida si sceglie per tutta la commessa: una posizione nuova prende la
guida dell'ultima posizione che ce l'ha (si cambia a mano se quell'infisso è diverso). I rilievi vecchi col codice
(«Sì · 18050») restano validi: la scheda di FP PRO li legge tutti e due.

## Novità della 3.7.0: tipo di anta, telaio e guide tapparella per FP PRO

Davide, 01/12/2026: per fare le liste ordini con FP PRO serve sapere quale anta e quale telaio. Nei serramenti:
- **Telaio** ha in più «L media» (quella che usiamo di solito, C26 Palmentieri), «L piccola» (a terra come
  listello per ribassare) e «Da decidere col cliente ?»;
- **Tipo di anta** (campo nuovo, obbligatorio con la serie MAR45): «Z in filo (L in filo)» come C34 Caruso,
  «Monti» come C26 Palmentieri, oppure «Da decidere col cliente ?».
Il campo `anta` va nel `dati_….json` e nel PDF; la scheda `FP PRO/ordini/rilievo-a-fppro.py` lo legge e sceglie la
tipologia DF di FP PRO, o fa la domanda se manca.
- **Guide tapparella** (campo nuovo, obbligatorio nei serramenti, facoltativo nelle verande): «No», oppure «Sì» col
  modello (codici FP PRO della serie MA_COM: 18062, la solita, poi 18050, 18061, 61106 guida avvolgibile), «Sì · modello da decidere»
  o «Da decidere col cliente ?». Va nel JSON come `guide` e nel PDF; in FP PRO la guida si mette sui montanti del telaio
  (C55 Pierno, 18050).

## Novità della 3.6.0: un secondo rilievo non sovrascrive più il primo

Il 27/11/2026 un rilievo già salvato è stato cambiato e rimandato, e su Dropbox ha preso il posto del primo
(la 3.5.0 riscriveva PDF, dati e foto sugli stessi nomi, e le foto di due rilievi dello stesso giorno finivano
nella stessa cartella). Da questa versione:

- **Il nome.** Il primo rilievo di un cliente in un giorno si chiama come sempre: `Rilievo_<Cliente>_<data>.pdf`,
  `dati_<Cliente>_<data>.json`, `Foto_<Cliente>_<data>/`. Se nella cartella uno di quei tre nomi c'è già, il
  rilievo nuovo prende `_2`, poi `_3`, **lo stesso numero su tutti e tre**: `Rilievo_<Cliente>_<data>_2.pdf`,
  `dati_<Cliente>_<data>_2.json`, `Foto_<Cliente>_<data>_2/`.
- **Quando si sceglie il numero.** Al momento del caricamento, guardando la cartella vera su Dropbox (`scegliBase`
  in `dbx.js`): vale anche se il rilievo è stato salvato senza linea e anche se il primo l'ha mandato un altro
  telefono. Se la cartella non si riesce a leggere il rilievo resta in coda, non parte alla cieca.
- **Rilievo già salvato, cambiato e rimandato.** L'app chiede «Hai corretto una misura?» oppure «È un altro
  rilievo dello stesso cliente?». *Correggo quello* riscrive i file che quel rilievo aveva già caricato, e solo
  quelli. *È un altro rilievo* lo salva accanto col numero nuovo e gli dà un id nuovo, così per la macchina dei
  preventivi è una pratica nuova; sul telefono resta il rilievo nuovo, il primo resta su Dropbox (o in coda, se
  non era ancora partito). Se non è cambiato niente la domanda non compare.
- **Mai sopra un file senza che sia stato chiesto.** Un file nuovo sale con `mode: add` senza rinomina: se nel
  frattempo il nome è stato preso, l'app sceglie un altro numero; se una parte del rilievo era già salita lascia
  che Dropbox aggiunga « (1)». `overwrite` si usa solo dopo «Correggo quello», sui percorsi di quel rilievo.
- **Cosa si vede**: «Salvato su Dropbox ✓ … · rilievo n. 2» dopo l'invio, nel riquadro dello stato e nell'archivio.
- **Chi legge quei file** (non va toccato niente): il workflow n8n «DF Rilievo — Caricato» e `lavora.py` sul VPS
  accettano qualsiasi `dati_*.json` nella cartella del lead e leggono il percorso che manda l'app; «c'è il lead
  di X» prende il `dati_*.json` modificato per ultimo e ricava il PDF dal nome dei dati (per questo il numero
  dev'essere lo stesso); il DDT dalla commessa prende la data più alta nel nome e, a pari data, l'ultimo in
  ordine alfabetico, cioè quello col numero.
- I rilievi mandati con le versioni di prima si riconoscono lo stesso (dal percorso salvato nella voce `invii`);
  una voce rimasta in coda dalla 3.5 parte come prima.
- Nella voce `invii`: `nomeBase` (il nome con cui è finito su Dropbox), `numero`, `impronta` (per capire se da
  allora è cambiato). Nella voce `outbox`: `schema: 2`, `base`, `baseDecisa`, `aggiorna`.
- Prova senza browser: `node prove/banco-nome.js` (dbx.js vero, memoria e Dropbox finti che rispettano `mode` e
  `autorename`; nomi inventati).

## Novità della 3.5.0: avviso alla macchina per il preventivo

- **Quando un rilievo di un nuovo cliente (lead) è stato caricato del tutto su Dropbox, l'app avvisa la «macchina»**: una chiamata
  al webhook di n8n «DF Rilievo — Caricato (app rilievo)» (`URL_AVVISO_RILIEVO` in testa a `dbx.js`) con id del rilievo, versione, cliente,
  cartella e percorsi veri di `dati_*.json` e del PDF. n8n lascia una nota per il VPS, che prepara il preventivo.
- **Solo i lead.** Un rilievo caricato in una commessa non avvisa nessuno.
- **Non blocca mai il caricamento.** Se l'avviso non parte (linea debole, n8n che non risponde) il rilievo resta «Su Dropbox ✓» e l'avviso viene
  **ritentato al giro dopo** (all'apertura, al ritorno della linea, ogni minuto): al massimo 3 tentativi per versione. Mai due avvisi riusciti per la
  stessa versione dello stesso rilievo; se il rilievo viene modificato e rimandato, l'avviso riparte una volta per la versione nuova.
- **Cosa si vede**: dopo l'invio, «Salvato su Dropbox ✓ … · Preventivo: la macchina ci lavora» (e la stessa riga nell'archivio). Lo stato
  dell'avviso sta nella voce `invii` (`avvisoMacchina: 'ok'|'errore: …'`, `avvisoMacchinaIl`, `avvisoVersione`, `avvisoTentativi`).
- **I rilievi già su Dropbox prima della 3.5.0 non vengono mai avvisati** (il segno `avvisoDovuto` nasce solo con il caricamento nuovo).
- Prova senza browser: `node prove/banco-avviso.js` (dbx.js vero, memoria e Dropbox finti, fetch che registra le chiamate; nomi inventati).

## Novità della 3.4.1: i referenti della rubrica aziendale

- **Più righe con lo stesso nome = una ditta sola.** Nella rubrica aziendale una ditta può avere la riga principale
  (col codice, la P.IVA, l'indirizzo) e una riga per ogni referente con il suo cellulare. Prima l'app teneva solo la
  prima riga e i referenti sparivano: scegliendo «Top Solutions s.r.l.» il telefono restava vuoto.
- **Nei suggerimenti sotto «Cliente / cantiere» e nella finestra Rubrica** la ditta compare una volta, e sotto di lei una
  voce per ogni referente con telefono, tipo «Top Solutions s.r.l. — Marco · 339 289 6852». Toccando la voce del referente
  si compilano cliente, telefono del referente, referente (solo per i clienti «azienda»: nel «rivenditore» quel campo è il
  cliente finale e non si tocca), email del referente (o della ditta), indirizzo, P.IVA e codice della riga principale.
- **Toccando la ditta senza referente**: se la riga principale ha un telefono si usa quello; se non ce l'ha e il referente
  col telefono è uno solo si usa il suo («Telefono di Marco»); se sono più d'uno il telefono resta vuoto, l'avviso dice
  «Scegli il referente: Marco, Paola» e il cursore va sul campo Telefono. Fra due numeri non si indovina.
- **La ricerca per cifre** trova anche i telefoni dei referenti e propone la voce giusta.
- Sotto la ditta compare «Referenti: Marco, Paola». Per i contatti senza righe doppie e per la rubrica del telefono
  non cambia niente.
- Prova senza browser: `node prove/banco-rubrica.js` (rubrica finta, nomi e numeri inventati).

## Novità della 3.4: grate del catalogo DF e persiane napoletane

- **I 17 disegni del «Catalogo grate DF»** (G·01 Posillipo … G·17 Miseno, quello mandato ad Abete il
  26/10/2026) sono nel disegno tecnico, ripresi dal sorgente `Cloude code/Catalogo Grate/genera-catalogo.py`
  su Dropbox con le stesse proporzioni. Nuovo gruppo **«Grate DF»** (ogni disegno come grata a 2 ante) e,
  per qualsiasi parte, riempimento **«Grata DF (catalogo)»** con la scelta del disegno a riquadri: vale
  per grate, **cancelli** e ringhiere. Sulle parti larghe (cancelli scorrevoli, carrai) il disegno si
  ripete a moduli. I cancelli del catalogo partono già con un disegno DF (si cambia toccando la parte).
- **Persiana napoletana** (in «Cancelli e grate» e in «Persiane»): ante a battente a lamelle che aprono
  verso l'esterno con lo **sportello a sporgere** in basso; l'altezza dello sportello si scrive per ogni
  anta e si adatta all'altezza della posizione. Nel PDF: «con sportello a sporgere alla napoletana h …».
- Se il catalogo grate cambia, va aggiornata anche la lista `GRATE` e la funzione `disegnoGrata` in `tecnico.js`.

## Novità della 3.3: disegno tecnico «a parti» (idea presa da fliwoX)

In ogni posizione, accanto a «Disegna», c'è **Disegno tecnico**:

- **Catalogo di modelli pronti** (72 dalla 3.4) in 8 gruppi: finestre (1–4 ante, anta-ribalta, con vasistas sopra o
  fisso sotto), portefinestre (con zoccolo, fisso laterale, sopraluce), scorrevoli e alzanti, porte e
  portoni (con sopraluce e laterali), verande (scorrevoli, battenti, a libro, con sopraluce a vasistas o
  sottoluce cieco), cancelli e grate (2 ante, pedonale, scorrevole, carraio + pedonale, ringhiera),
  persiane, zanzariere, pannelli. Il modello prende **L × H della posizione**.
- **Tocchi una parte e la cambi**: apertura (fisso, battente SX/DX, anta-ribalta, vasistas, a sporgere,
  scorrevole, bilico, a libro), riempimento (vetro, pannello, sbarre, lamelle, rete, vuoto), verso
  (interno/esterno), zoccolo cieco; la **dividi** in colonne o righe, aggiungi **sopraluce/sottoluce**,
  aggiungi o togli un'anta, dai la **misura** alla singola parte (le altre si adattano).
- **Componi**: «+ Modello a destra / sinistra / sopra / sotto» per affiancare telai (portafinestra +
  finestra, veranda + porta, carraio + pedonale…).
- **Vista frontale** (da interno o da esterno, con le quote di ogni parte calcolate da sole) e **pianta**
  con il verso di apertura delle ante e gli scorrevoli.
- Nel **PDF** il disegno esce grande, con frontale + pianta e la descrizione di ogni parte; su Dropbox
  c'è anche `PosNN_disegno_tecnico.jpg`, e nel `dati_….json` lo schema (`tecnico.schema`) per riaprirlo.
- Il disegno a mano libera resta com'era (per schizzi, note e foto).

## Novità della 3.2

- **Rubrica aziendale**: i clienti si cercano nella rubrica unica `Ufficio/Rubrica/Rubrica Selvaggia.xlsx`
  su Dropbox (per nome, telefono, città o P.IVA). L'app la scarica, ne tiene una copia sul telefono per
  lavorare senza linea e la riscarica solo quando è cambiata (al massimo ogni 6 ore, o col tasto
  «Aggiorna»). **Non la modifica**: i clienti nuovi restano «sul telefono · da registrare in rubrica
  aziendale», e nel file `dati_….json` c'è `cliente_in_rubrica_aziendale: false`.
  Il percorso del file si cambia in *Impostazioni → Rubrica aziendale*.
- **WhatsApp e Telegram** con le loro icone.
- **Numero civico**: nella mappa c'è il campo «N° civico» (preso da quello che avevi scritto, o da
  OpenStreetMap quando lo conosce), e scegliendo un indirizzo suggerito il civico scritto non si perde più.
- **Coordinate per gli operai**: sotto l'indirizzo e nel PDF ci sono le coordinate precise con i link
  che aprono il navigatore in **Google Maps** e **Apple Maps**, più «Copia». Si vede se il punto è
  preciso (scelto sulla mappa) o approssimato (preso dall'indirizzo). Nel `dati_….json` sono in `mappe`.

## Novità della 3.1 (idee prese dai video di fliwoX)

- **«Che misura hai preso?»** per ogni posizione: esterne (fuori telaio), luce muro, finita, altro.
  Obbligatorio dove sono obbligatorie L e H: in officina devono sapere se togliere o no.
- **Tre prese per lato** (spunta): L alto/centro/basso, H sinistra/centro/destra, diagonali facoltative.
  In L e H va la **minima**; se le prese o le diagonali differiscono di più di 5 mm l'app avvisa
  (muro storto o fuori squadro). «Tutte uguali alla prima» ricopia la prima misura.
- **Accesso al cantiere** per tutto il rilievo: piano (obbligatorio), mezzo di salita, difficoltà,
  note per la posa. Nel PDF come «Posa e logistica»; piano e mezzo di salita vanno anche in rubrica.
- **Telaio lato per lato** (spunta, per infissi, verande, porte, portoni e sportelli): profilo Z / L / T /
  a muro per ogni lato e rifilo in mm.

## Installarla sul telefono

1. Apri l'indirizzo dell'app **con la linea** (la prima volta serve internet).
2. **Android (Chrome):** menu ⋮ → *Installa app* (o *Aggiungi a schermata Home*).
   **iPhone (Safari):** tasto Condividi → *Aggiungi alla schermata Home*.
3. Da quel momento usa l'icona **DF** sulla schermata Home: funziona anche offline.

> Su iPhone l'app installata ha una memoria separata da Safari. Se avevi un rilievo aperto in Safari,
> da Safari fai *Impostazioni → Esporta backup* e poi nell'app *Impostazioni → Importa*.

## Collegare Dropbox (una volta per telefono)

Impostazioni (ingranaggio) → segui i 3 passi: crea l'app su dropbox.com/developers/apps
(Scoped access, Full Dropbox, permessi `files.content.write` e `files.content.read`), incolla la
*App key*, apri l'autorizzazione e incolla il codice. Se il telefono era già collegato con la versione
precedente, il collegamento viene ripreso da solo.

A gennaio cambia l'anno della cartella in *Impostazioni → Cartella delle commesse*.

## Pubblicare una versione nuova

I file dell'app restano in copia sul telefono: perché i telefoni prendano la versione nuova bisogna
cambiare il numero di versione **in tutti questi punti** (cerca il numero di adesso, `3.8.1`):

- `sw.js` → `VERSIONE` e i `?v=` nella lista `FILE_APP` e in `importScripts`
- `index.html` → i `?v=` di `app.css`, `dbx.js`, `tecnico.js`, `app.js`
- `app.js` → `VERSIONE_APP`

Alla prima apertura con linea l'app mostra «Nuova versione pronta → Aggiorna ora».

## File

| File | Cosa contiene |
|---|---|
| `index.html` | la pagina e le icone |
| `app.css` | la grafica (token del sito) |
| `app.js` | il modulo, le schede per tipologia, disegni/foto, mappa, PDF, archivio |
| `tecnico.js` | il disegno tecnico «a parti»: catalogo dei modelli, frontale, pianta, quote |
| `dbx.js` | memoria del telefono (IndexedDB), coda d'invio a Dropbox e nome dei file (usato anche dal service worker) |
| `prove/` | i banchi di prova senza browser: `banco-nome.js`, `banco-avviso.js`, `banco-rubrica.js` |
| `sw.js` | service worker: app offline, mappe già viste, invio in background |
| `vendor/` | jsPDF 2.5.1, Leaflet 1.9.4 e SheetJS 0.18.5 (lettura della rubrica Excel) in locale |
| `fonts/` | Inter e Chakra Petch in locale |
