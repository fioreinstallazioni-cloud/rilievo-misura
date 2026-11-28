/* ═══════════════════════════════════════════════════════════════════════
   Rilievo misure — memoria del telefono (IndexedDB) e invii a Dropbox.
   Lo usano sia la pagina sia il service worker (sw.js), quindi qui non si
   tocca mai il DOM.

   Archivi (object store):
   - rilievi : i rilievi, uno per record { id, createdAt, updatedAt, data }
   - kv      : impostazioni (Dropbox, rubrica, commesse, rilievo aperto…)
   - outbox  : la coda degli invii: { id = id rilievo, cartella, files[] }
               ogni file porta i suoi byte (ArrayBuffer) finché non è caricato
   - invii   : lo stato dell'invio di ogni rilievo (in coda, inviato, errore)
               — tenuto separato da «rilievi» così il salvataggio automatico
               della pagina e il caricamento in background non si pestano.
   ═══════════════════════════════════════════════════════════════════ */
(function (root) {
  'use strict';

  /* Avviso alla «macchina»: quando un rilievo di un LEAD è stato caricato del tutto su Dropbox, l'app chiama questo webhook di n8n
     (workflow «DF Rilievo — Caricato (app rilievo)»), che lascia una nota al VPS: da lì la macchina prepara il preventivo.
     L'indirizzo è PUBBLICO apposta (sta nel codice di una pagina pubblica, come quello del modulo del sito): la sicurezza non sta
     nell'indirizzo ma nei controlli di n8n (solo percorsi dentro la cartella dei lead, freno per indirizzo) e del VPS. */
  var URL_AVVISO_RILIEVO = 'https://n8n.srv1773053.hstgr.cloud/webhook/df-rilievo-caricato-fc2c83';
  var AVVISO_TENTATIVI = 3;   // in tutto, per ogni versione di un rilievo

  var DB_NAME = 'df-rilievo';
  var DB_VER = 1;
  var STORES = ['rilievi', 'kv', 'outbox', 'invii'];
  var dbp = null;

  function openDB() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!root.indexedDB) { rej(new Error('IndexedDB non disponibile')); return; }
      var rq = root.indexedDB.open(DB_NAME, DB_VER);
      rq.onupgradeneeded = function () {
        var db = rq.result;
        if (!db.objectStoreNames.contains('rilievi')) db.createObjectStore('rilievi', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('invii')) db.createObjectStore('invii', { keyPath: 'id' });
      };
      rq.onsuccess = function () {
        var db = rq.result;
        db.onversionchange = function () { db.close(); dbp = null; };
        res(db);
      };
      rq.onerror = function () { rej(rq.error); };
      rq.onblocked = function () { rej(new Error('Memoria bloccata da un\'altra scheda aperta')); };
    });
    dbp.catch(function () { dbp = null; });
    return dbp;
  }

  function reqP(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }

  var store = {
    get: function (st, key) { return openDB().then(function (db) { return reqP(db.transaction(st).objectStore(st).get(key)); }); },
    getAll: function (st) { return openDB().then(function (db) { return reqP(db.transaction(st).objectStore(st).getAll()); }); },
    count: function (st) { return openDB().then(function (db) { return reqP(db.transaction(st).objectStore(st).count()); }); },
    /* la promessa si risolve solo a scrittura conclusa (transazione completa) */
    put: function (st, val, key) {
      return openDB().then(function (db) {
        return new Promise(function (res, rej) {
          var t = db.transaction(st, 'readwrite');
          var os = t.objectStore(st);
          if (key === undefined) os.put(val); else os.put(val, key);
          t.oncomplete = function () { res(val); };
          t.onerror = function () { rej(t.error); };
          t.onabort = function () { rej(t.error || new Error('Scrittura annullata')); };
        });
      });
    },
    del: function (st, key) {
      return openDB().then(function (db) {
        return new Promise(function (res, rej) {
          var t = db.transaction(st, 'readwrite');
          t.objectStore(st).delete(key);
          t.oncomplete = function () { res(); };
          t.onerror = function () { rej(t.error); };
        });
      });
    }
  };
  function kvGet(k) { return store.get('kv', k); }
  function kvSet(k, v) { return store.put('kv', v, k); }

  /* ── avvisi fra pagina e service worker ─────────────────────────────── */
  var canale = null;
  try { if (root.BroadcastChannel) canale = new root.BroadcastChannel('df-rilievo'); } catch (e) { canale = null; }
  function annuncia(msg) { try { if (canale) canale.postMessage(msg); } catch (e) {} }

  /* ── errori con un codice, così si sa se riprovare ─────────────────── */
  function errore(code, msg) { var e = new Error(msg); e.code = code; return e; }
  // rete      → manca la linea o è troppo lenta: si riprova da soli
  // ricollega → il collegamento a Dropbox non vale più: va rifatto
  // noncoll   → Dropbox non è collegato su questo telefono
  // dropbox   → Dropbox ha rifiutato il file (si mostra il messaggio)

  function fetchT(url, opts, ms) {
    var ctrl = root.AbortController ? new root.AbortController() : null;
    var o = Object.assign({}, opts || {});
    if (ctrl) o.signal = ctrl.signal;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 30000) : null;
    return root.fetch(url, o).then(function (r) { if (timer) clearTimeout(timer); return r; }, function (e) {
      if (timer) clearTimeout(timer);
      throw errore('rete', 'Nessuna linea (' + (e && e.name === 'AbortError' ? 'tempo scaduto' : 'rete non raggiungibile') + ')');
    });
  }

  /* l'header Dropbox-API-Arg accetta solo ASCII */
  function asciiSafe(s) { return s.replace(/[\u007f-￿]/g, function (c) { return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4); }); }

  /* ── Dropbox ────────────────────────────────────────────────────────── */
  function cfg() { return kvGet('dbx').then(function (c) { return c || {}; }); }
  function setCfg(c) { return kvSet('dbx', c); }
  function collegato() { return cfg().then(function (c) { return !!c.refresh; }); }

  function token(forza) {
    return cfg().then(function (c) {
      if (!c.refresh) throw errore('noncoll', 'Dropbox non è collegato su questo telefono');
      if (!forza && c.access && c.exp && c.exp > Date.now() + 60000) return c.access;
      return fetchT('https://api.dropboxapi.com/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: c.refresh, client_id: c.key }).toString()
      }, 20000).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (r.ok && d.access_token) {
            c.access = d.access_token; c.exp = Date.now() + (d.expires_in || 14400) * 1000;
            return setCfg(c).then(function () { return c.access; });
          }
          if (d.error === 'invalid_grant' || r.status === 400 || r.status === 401) throw errore('ricollega', 'Il collegamento a Dropbox non vale più: ricollegalo dalle impostazioni');
          if (r.status >= 500 || r.status === 429) throw errore('rete', 'Dropbox non risponde (' + r.status + ')');
          throw errore('dropbox', 'Rinnovo del collegamento fallito: ' + (d.error_description || d.error || r.status));
        });
      });
    });
  }

  function scambiaCodice(code) {
    return cfg().then(function (c) {
      return fetchT('https://api.dropboxapi.com/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: code.trim(), grant_type: 'authorization_code', client_id: c.key, code_verifier: c.verifier || '' }).toString()
      }, 20000).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (d) {
        if (!d.refresh_token) throw errore('dropbox', d.error_description || d.error || 'Codice non valido');
        c.refresh = d.refresh_token; delete c.verifier;
        if (d.access_token) { c.access = d.access_token; c.exp = Date.now() + (d.expires_in || 14400) * 1000; }
        return setCfg(c).then(function () { return true; });
      });
    });
  }

  function chiamaApi(url, corpo, tk) {
    return fetchT(url, {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo)
    }, 20000);
  }

  /* modo: 'overwrite' riscrive il file (solo dove chi usa l'app ha detto «correggo quello»); 'nuovo' lo crea e, se il nome è già preso da un file
     diverso, NON lo tocca e risponde «occupato»; 'add' lo crea e, se il nome è preso, lascia che Dropbox aggiunga « (1)». Nessuno dei tre perde un file
     senza che sia stato chiesto. */
  function carica(path, dati, modo, tk) {
    var arg = { path: path, mode: modo === 'overwrite' ? 'overwrite' : 'add', autorename: modo === 'add', mute: true };
    return fetchT('https://content.dropboxapi.com/2/files/upload', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + tk, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': asciiSafe(JSON.stringify(arg)) },
      body: dati
    }, 120000).then(function (r) {
      if (r.ok) return r.json();
      return r.text().then(function (t) {
        if (r.status === 401) throw errore('token', 'Token scaduto');
        if (r.status === 429 || r.status >= 500) throw errore('rete', 'Dropbox occupato (' + r.status + '), riprovo più tardi');
        if (r.status === 409 && /insufficient_space/.test(t)) throw errore('dropbox', 'Dropbox è pieno: libera spazio');
        if (r.status === 409 && /conflict/.test(t)) throw errore('occupato', 'Su Dropbox c\'è già un file con questo nome: ' + path.split('/').pop());
        throw errore('dropbox', 'Dropbox ha rifiutato il file (' + r.status + '): ' + t.slice(0, 200));
      });
    });
  }

  function caricaConRinnovo(path, dati, modo, tk) {
    return carica(path, dati, modo, tk.v).catch(function (e) {
      if (e.code !== 'token') throw e;
      return token(true).then(function (nuovo) { tk.v = nuovo; return carica(path, dati, modo, nuovo); });
    });
  }

  /* metadati di un file (serve la «rev» per non riscaricare un file che non è cambiato) */
  function metadati(path) {
    return token().then(function (tk) {
      return chiamaApi('https://api.dropboxapi.com/2/files/get_metadata', { path: path }, tk);
    }).then(function (r) {
      if (r.ok) return r.json();
      return r.text().then(function (t) {
        if (r.status === 409 && /not_found/.test(t)) throw errore('dropbox', 'File non trovato su Dropbox: ' + path);
        throw errore(r.status >= 500 ? 'rete' : 'dropbox', 'Dropbox non risponde (' + r.status + ')');
      });
    });
  }
  /* scarica un file intero (la rubrica aziendale) */
  function scarica(path) {
    return token().then(function (tk) {
      return fetchT('https://content.dropboxapi.com/2/files/download', {
        method: 'POST', headers: { 'Authorization': 'Bearer ' + tk, 'Dropbox-API-Arg': asciiSafe(JSON.stringify({ path: path })) }
      }, 60000);
    }).then(function (r) {
      if (!r.ok) throw errore(r.status >= 500 ? 'rete' : 'dropbox', 'Download non riuscito (' + r.status + ')');
      return r.arrayBuffer();
    });
  }

  function elencoCartelle(path) {
    return token().then(function (tk) {
      return chiamaApi('https://api.dropboxapi.com/2/files/list_folder', { path: path, recursive: false, limit: 2000 }, tk);
    }).then(function (r) {
      if (!r.ok) throw errore(r.status >= 500 ? 'rete' : 'dropbox', 'Elenco cartelle non disponibile (' + r.status + ')');
      return r.json();
    }).then(function (d) {
      return (d.entries || []).filter(function (e) { return e['.tag'] === 'folder'; }).map(function (e) { return e.name; });
    });
  }

  /* ── il nome dei file di un rilievo su Dropbox (dalla 3.6) ───────────────
     Il primo rilievo di un cliente in un giorno si chiama Rilievo_<Cliente>_<data>.pdf, dati_<Cliente>_<data>.json e Foto_<Cliente>_<data>/.
     Se nella cartella uno di quei tre nomi c'è già, il rilievo nuovo prende _2, poi _3…, lo STESSO numero su tutti e tre: chi legge (la macchina
     dei preventivi) ricava il PDF dal nome del dati_*.json. Il numero si sceglie qui, al momento del caricamento, guardando la cartella vera:
     vale anche senza linea al momento del salvataggio e anche se il primo rilievo l'ha mandato un altro telefono. */
  function baseNumero(base, n) { return n > 1 ? base + '_' + n : base; }
  function nomiRilievo(b) { return ['Rilievo_' + b + '.pdf', 'dati_' + b + '.json', 'Foto_' + b]; }
  /* «…/dati_Rossi_2026-11-27_2.json» → «Rossi_2026-11-27_2» */
  function baseDaPercorso(p) {
    var n = String(p || '').split('/').pop();
    var m = n.match(/^(?:Rilievo_|dati_)(.+)\.(?:pdf|json)$/i);
    return m ? m[1] : '';
  }
  /* i nomi (minuscoli) di file e cartelle dentro una cartella; se la cartella non c'è ancora, nessuno */
  function nomiInCartella(path, tk) {
    var nomi = {};
    function pagina(r) {
      if (r.status === 409) return r.text().then(function (t) { if (/not_found/.test(t)) return nomi; throw errore('dropbox', 'Non riesco a leggere la cartella su Dropbox (409)'); });
      if (r.status === 401) throw errore('token', 'Token scaduto');
      if (!r.ok) throw errore(r.status === 429 || r.status >= 500 ? 'rete' : 'dropbox', 'Non riesco a leggere la cartella su Dropbox (' + r.status + ')');
      return r.json().then(function (d) {
        (d.entries || []).forEach(function (e) { nomi[String(e.name || '').toLowerCase()] = true; });
        if (d.has_more && d.cursor) return chiamaApi('https://api.dropboxapi.com/2/files/list_folder/continue', { cursor: d.cursor }, tk.v).then(pagina);
        return nomi;
      });
    }
    var prima = function () { return chiamaApi('https://api.dropboxapi.com/2/files/list_folder', { path: path, recursive: false, limit: 2000 }, tk.v).then(pagina); };
    return prima().catch(function (e) {
      if (e.code !== 'token') throw e;
      return token(true).then(function (nuovo) { tk.v = nuovo; return prima(); });
    });
  }
  /* il primo numero libero: nessuno dei tre nomi del rilievo esiste già nella cartella */
  function scegliBase(cartella, base, tk) {
    return nomiInCartella(cartella, tk).then(function (nomi) {
      for (var n = 1; n < 1000; n++) {
        var b = baseNumero(base, n);
        if (!nomiRilievo(b).some(function (x) { return nomi[x.toLowerCase()]; })) return { base: b, numero: n };
      }
      throw errore('dropbox', 'Troppi rilievi con lo stesso nome in questa cartella');
    });
  }
  /* Questo rilievo è già stato mandato (o è già in coda) in questa cartella? Lo chiede la pagina prima di rimetterlo in coda.
     { tipo: 'nuovo' } oppure { tipo: 'gia', dove: 'dropbox'|'coda', quando, impronta, versione, aggiorna }: `aggiorna` dice su quali file
     riscrivere SE chi usa l'app risponde «correggo quello» ({ percorsi, base, numero }); è null se di quel rilievo non è ancora salito niente. */
  function pianoInvio(prec, codaPrec, cartella) {
    if (codaPrec && codaPrec.cartella === cartella) {
      var ag = codaPrec.aggiorna || null, percorsi = {};
      if (ag) Object.keys(ag.percorsi || {}).forEach(function (k) { percorsi[k] = ag.percorsi[k]; });
      (codaPrec.files || []).forEach(function (f) { if (f.fatto && f.risultato) percorsi[f.chiave || f.nome] = f.risultato; });
      var b = ag ? ag.base : (codaPrec.baseDecisa || (codaPrec.schema === 2 ? '' : baseDaPercorso(((codaPrec.files || [])[0] || {}).path)));
      var haFile = Object.keys(percorsi).length > 0;
      var inCoda = { tipo: 'gia', dove: 'coda', quando: codaPrec.createdAt, impronta: codaPrec.impronta || '', versione: codaPrec.versione,
               aggiorna: (b && (ag || haFile || codaPrec.baseDecisa)) ? { percorsi: percorsi, base: b, numero: ag ? ag.numero : (codaPrec.numero || 1) } : null };
      if (!inCoda.aggiorna) { var giu = suDropbox(); if (giu) inCoda.aggiorna = giu.aggiorna; }   // in coda non è salito niente, ma una versione di prima è già su Dropbox
      return inCoda;
    }
    return suDropbox() || { tipo: 'nuovo' };
    function suDropbox() {
      if (!(prec && prec.cartella === cartella && prec.percorsi && (prec.percorsi.json || prec.percorsi.pdf))) return null;
      var bb = prec.nomeBase || baseDaPercorso(prec.percorsi.json || prec.percorsi.pdf);
      return { tipo: 'gia', dove: 'dropbox', quando: prec.inviatoIl, impronta: prec.impronta || '', versione: prec.versione,
               aggiorna: bb ? { percorsi: prec.percorsi, base: bb, numero: prec.numero || 1 } : null };
    }
  }

  /* ── avviso alla macchina (solo lead) ───────────────────────────────── */
  function versioneApp() { return String(root.VERSIONE_APP || String(root.VERSIONE || '').replace(/^rilievo-v/, '') || ''); }
  /* la destinazione è un lead? (le voci di prima della 3.5 non hanno destType: si guarda la cartella) */
  function eLead(it) {
    if (it.destType) return it.destType === 'lead';
    return /\/Lead\/[^\/]+\/?$/.test(String(it.cartella || ''));
  }
  /* Manda l'avviso per un rilievo già caricato. Non lancia MAI errori e non tocca lo stato dell'invio: scrive solo i campi avviso* nella voce
     «invii». Mai due avvisi riusciti per la stessa versione dello stesso rilievo; al massimo AVVISO_TENTATIVI tentativi per versione. */
  function avvisaMacchina(id) {
    return store.get('invii', id).then(function (inv) {
      if (!inv || inv.stato !== 'inviato' || !inv.avvisoDovuto) return null;
      var ver = inv.versione, stessa = inv.avvisoVersione === ver;
      if (stessa && inv.avvisoMacchina === 'ok') return null;
      var tent = stessa ? (inv.avvisoTentativi || 0) : 0;
      if (tent >= AVVISO_TENTATIVI) return null;
      var perc = inv.percorsi || {};
      var corpo = { rilievoId: id, versione: ver, cliente: inv.cliente || '', destType: 'lead', cartella: inv.cartella || '',
                    dati: perc.json || '', pdf: perc.pdf || '', app: versioneApp() };
      var esito = function (ok, testo) {
        return aggiornaInvio(id, { avvisoMacchina: ok ? 'ok' : 'errore: ' + testo, avvisoMacchinaIl: Date.now(), avvisoVersione: ver, avvisoTentativi: tent + 1 });
      };
      return fetchT(URL_AVVISO_RILIEVO, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(corpo) }, 15000).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (r.ok && d && d.ok === true) return esito(true);
          return esito(false, 'risposta ' + r.status + (d && d.motivo ? ' (' + String(d.motivo).slice(0, 80) + ')' : ''));
        });
      }, function (e) { return esito(false, (e && e.message) || 'rete'); });
    }).catch(function () { return null; });
  }
  /* quanti rilievi hanno un avviso ancora da riprovare */
  function avvisiDaRiprovare() {
    return store.getAll('invii').then(function (tutti) {
      return tutti.filter(function (inv) {
        if (inv.stato !== 'inviato' || !inv.avvisoDovuto) return false;
        var stessa = inv.avvisoVersione === inv.versione;
        return !(stessa && inv.avvisoMacchina === 'ok') && (stessa ? (inv.avvisoTentativi || 0) : 0) < AVVISO_TENTATIVI;
      });
    }).catch(function () { return []; });
  }
  /* al giro dopo: gli avvisi non riusciti si riprovano (non a telefono senza linea: sarebbe un tentativo buttato) */
  function ripassaAvvisi(appena) {
    if (root.navigator && root.navigator.onLine === false) return Promise.resolve();
    return avvisiDaRiprovare().then(function (l) {
      l = l.filter(function (inv) { return !(appena && appena[inv.id]); });
      var i = 0;
      function prossimo() { if (i >= l.length) return null; return avvisaMacchina(l[i++].id).then(prossimo); }
      return prossimo();
    }).catch(function () {});
  }

  /* ── la coda degli invii ─────────────────────────────────────────────── */
  function aggiornaInvio(id, patch) {
    return store.get('invii', id).then(function (cur) {
      var v = Object.assign({ id: id }, cur || {}, patch, { aggiornatoIl: Date.now() });
      return store.put('invii', v);
    });
  }

  /* se nel frattempo il rilievo è stato rimesso in coda (versione nuova),
     non si tocca la voce nuova: la si manda al giro successivo */
  function stessaVoce(it) {
    return store.get('outbox', it.id).then(function (cur) { return !!cur && cur.createdAt === it.createdAt; });
  }
  function salvaVoce(it) { return stessaVoce(it).then(function (ok) { if (ok) return store.put('outbox', it); }); }
  function togliVoce(it) { return stessaVoce(it).then(function (ok) { if (ok) return store.del('outbox', it.id); return 'sostituita'; }); }

  var occupato = false;
  function conBlocco(fn) {
    var nav = root.navigator;
    if (nav && nav.locks && nav.locks.request) {
      return nav.locks.request('df-invio-dropbox', { ifAvailable: true }, function (lock) {
        if (!lock) return { occupato: true };
        return fn();
      });
    }
    if (occupato) return Promise.resolve({ occupato: true });
    occupato = true;
    return Promise.resolve().then(fn).then(function (r) { occupato = false; return r; }, function (e) { occupato = false; throw e; });
  }

  /* Prova a mandare tutto quello che è in coda. Non lancia mai errori:
     restituisce un riassunto { inviati, rimasti, errore }. */
  function svuotaCoda(origine) {
    return conBlocco(function () {
      var appena = {};   // i rilievi avvisati in questo giro: il ripasso li lascia al giro dopo
      return svuotaOutbox(origine, appena).then(function (esito) { return ripassaAvvisi(appena).then(function () { return esito; }); });
    }).then(function (r) { annuncia({ tipo: 'coda-finita', esito: r }); return r; }, function (e) {
      return { inviati: 0, rimasti: -1, errore: e && e.message, codice: 'interno' };
    });
  }
  function svuotaOutbox(origine, appena) {
    return Promise.resolve().then(function () {
      return store.getAll('outbox').then(function (items) {
        items.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
        var esito = { inviati: 0, rimasti: items.length, errore: null, codice: null, origine: origine || '' };
        if (!items.length) return esito;
        var tk = { v: null };
        return token().then(function (t) { tk.v = t; }).then(function () {
          var i = 0;
          function prossimo() {
            if (i >= items.length) return esito;
            var it = items[i++];
            return aggiornaInvio(it.id, { stato: 'invio', errore: null }).then(function () {
              annuncia({ tipo: 'invio', id: it.id });
              var j = 0;
              /* dove va un file e come: le voci di prima della 3.6 portano già percorso e modo; dalla 3.6 il nome si decide qui */
              function dove(f) {
                if (it.schema !== 2) return { path: f.path, modo: f.modo };
                var gia = it.aggiorna && it.aggiorna.percorsi && it.aggiorna.percorsi[f.chiave];
                if (gia) return { path: gia, modo: 'overwrite' };          // «correggo quello»: il file che questo stesso rilievo aveva già caricato
                return { path: it.cartella + '/' + f.pre + (it.aggiorna ? it.aggiorna.base : it.baseDecisa) + f.post, modo: 'nuovo' };
              }
              function nome() {
                if (it.schema !== 2 || it.aggiorna || it.baseDecisa) return Promise.resolve();
                return scegliBase(it.cartella, it.base, tk).then(function (s) { it.baseDecisa = s.base; it.numero = s.numero; return salvaVoce(it); });
              }
              function file() {
                if (j >= it.files.length) return null;
                var f = it.files[j++];
                if (f.fatto) return file();
                var d = dove(f);
                return caricaConRinnovo(d.path, f.dati, d.modo, tk).catch(function (e) {
                  if (e.code !== 'occupato') throw e;
                  /* il nome è stato preso da un altro rilievo fra l'elenco e il caricamento: se di questo non è ancora salito niente si
                     sceglie un altro numero; altrimenti si lascia che Dropbox aggiunga « (1)». Mai sopra il file che c'è. */
                  var niente = !it.aggiorna && !it.files.some(function (x) { return x.fatto; });
                  if (niente && (it.cambiNome || 0) < 3) {
                    it.cambiNome = (it.cambiNome || 0) + 1; it.baseDecisa = null;
                    return nome().then(function () { return caricaConRinnovo(dove(f).path, f.dati, 'nuovo', tk); });
                  }
                  return caricaConRinnovo(d.path, f.dati, 'add', tk);
                }).then(function (res) {
                  f.fatto = true; f.risultato = res && res.path_display; f.dati = null; // i byte non servono più
                  return salvaVoce(it).then(file);
                });
              }
              return nome().then(file);
            }).then(function () {
              var percorsi = {};
              it.files.forEach(function (f) { percorsi[f.chiave || f.nome] = f.risultato || f.path; });
              return togliVoce(it).then(function (esitoTogli) {
                var patch = { inviatoIl: Date.now(), cartella: it.cartella, percorsi: percorsi, versione: it.versione, errore: null, tentativi: 0,
                              cliente: it.cliente || '', destType: eLead(it) ? 'lead' : 'commessa', avvisoDovuto: eLead(it) };
                if (it.schema === 2) {   // con che nome è finito su Dropbox (serve a «correggo quello» e a dirlo a chi usa l'app)
                  patch.nomeBase = it.aggiorna ? it.aggiorna.base : it.baseDecisa;
                  patch.numero = it.aggiorna ? (it.aggiorna.numero || 1) : (it.numero || 1);
                  patch.impronta = it.impronta || '';
                }
                patch.stato = esitoTogli === 'sostituita' ? 'in_coda' : 'inviato';
                return aggiornaInvio(it.id, patch);
              }).then(function () {
                // rilievo caricato del tutto: si avvisa la macchina (solo lead; non blocca e non fa fallire niente)
                if (appena) appena[it.id] = true;
                return avvisaMacchina(it.id);
              }).then(function () {
                esito.inviati++; esito.rimasti--;
                annuncia({ tipo: 'inviato', id: it.id, cliente: it.cliente });
                return prossimo();
              });
            }, function (e) {
              it.tentativi = (it.tentativi || 0) + 1; it.ultimoErrore = e.message; it.ultimoTentativo = Date.now();
              return salvaVoce(it).then(function () {
                var stato = (e.code === 'rete') ? 'in_coda' : 'errore';
                return aggiornaInvio(it.id, { stato: stato, errore: e.code === 'rete' ? null : e.message, tentativi: it.tentativi });
              }).then(function () {
                esito.errore = e.message; esito.codice = e.code;
                annuncia({ tipo: 'errore', id: it.id, codice: e.code, messaggio: e.message });
                // senza linea o senza collegamento è inutile provare gli altri
                if (e.code === 'rete' || e.code === 'ricollega' || e.code === 'noncoll') return esito;
                return prossimo();
              });
            });
          }
          return prossimo();
        }, function (e) {
          esito.errore = e.message; esito.codice = e.code;
          var stato = e.code === 'rete' ? 'in_coda' : 'errore';
          return Promise.all(items.map(function (it) {
            return aggiornaInvio(it.id, { stato: stato, errore: e.code === 'rete' ? null : e.message });
          })).then(function () { annuncia({ tipo: 'errore', codice: e.code, messaggio: e.message }); return esito; });
        });
      });
    });
  }

  root.DFStore = { openDB: openDB, store: store, kvGet: kvGet, kvSet: kvSet, STORES: STORES };
  root.DFDropbox = {
    cfg: cfg, setCfg: setCfg, collegato: collegato, token: token, scambiaCodice: scambiaCodice,
    elencoCartelle: elencoCartelle, metadati: metadati, scarica: scarica, svuotaCoda: svuotaCoda, pianoInvio: pianoInvio, baseDaPercorso: baseDaPercorso, aggiornaInvio: aggiornaInvio, annuncia: annuncia, avvisiDaRiprovare: avvisiDaRiprovare,
    canale: function () { return canale; }
  };
})(typeof self !== 'undefined' ? self : this);
