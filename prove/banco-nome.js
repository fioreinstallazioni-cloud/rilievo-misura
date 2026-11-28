#!/usr/bin/env node
/* Banco di prova del NOME dei file su Dropbox (3.6.0): un secondo rilievo dello stesso cliente resta accanto al primo (_2, _3) e nessun file
   viene riscritto senza che chi usa l'app abbia risposto «correggo quello».
   Si lancia con:  node prove/banco-nome.js
   Carica il VERO dbx.js in un sandbox `vm`, con una memoria finta e un Dropbox finto che si comporta come quello vero su `mode`, `autorename`,
   elenco della cartella a pagine e cartella che non esiste. La voce in coda è costruita come la costruisce mettiInCoda in app.js.
   Nomi, misure e indirizzi sono INVENTATI. */
'use strict';
var fs = require('fs'), vm = require('vm'), path = require('path');
var src = fs.readFileSync(path.join(__dirname, '..', 'dbx.js'), 'utf8');
var avv = fs.readFileSync(path.join(__dirname, 'banco-avviso.js'), 'utf8');
var fakeIDB = new Function(avv.slice(avv.indexOf('function fakeIDB()'), avv.indexOf('/* ── una sessione')) + '; return fakeIDB;')();
var LEAD = '/Ufficio/COMMESSE/Commesse Installazioni 2026/Lead/zzz Prova';

/* ── un Dropbox finto, condiviso fra più telefoni ─────────────────────── */
function dropboxFinto() {
  var file = new Map();   // percorso minuscolo → { p, c (contenuto), di (id del rilievo che l'ha scritto) }
  var d = { file: file, sovrascritti: [], rinominati: [], elenchi: 0, prima: null, cade: null };
  d.metti = function (p, c, di) { file.set(p.toLowerCase(), { p: p, c: c, di: di || 'altri' }); };
  d.ha = function (p) { return file.has(p.toLowerCase()); };
  d.leggi = function (p) { var f = file.get(p.toLowerCase()); return f ? f.c : null; };
  d.nomi = function (cart) { return Array.from(file.values()).map(function (f) { return f.p; }).filter(function (p) { return p.indexOf(cart + '/') === 0; }).map(function (p) { return p.slice(cart.length + 1); }).sort(); };
  d.upload = function (arg, corpo) {
    var c = Buffer.from(corpo).toString(), di = c.split('|')[0], p = arg.path, k = p.toLowerCase();
    if (d.cade && d.cade(arg)) return { rete: true };
    if (d.prima) d.prima(arg);
    var c0 = file.get(k);
    if (c0 && c0.c !== c) {
      if (arg.mode === 'overwrite') d.sovrascritti.push({ p: p, di: di, era: c0.di });
      else if (!arg.autorename) return { conflitto: true };
      else { var n = 1, q; do { q = p.replace(/(\.[a-z]+)$/i, ' (' + n + ')$1'); n++; } while (file.has(q.toLowerCase())); p = q; k = q.toLowerCase(); d.rinominati.push(p); }
    }
    file.set(k, { p: p, c: c, di: di });
    return { path: p };
  };
  d.elenco = function (cart) {
    var pref = cart.toLowerCase() + '/', nomi = {}, c = false;
    file.forEach(function (f, k) { if (k.indexOf(pref) === 0) { c = true; nomi[f.p.slice(cart.length + 1).split('/')[0]] = true; } });
    return c ? Object.keys(nomi) : null;   // null = la cartella non esiste
  };
  return d;
}

/* ── un telefono: memoria nuova, dbx.js nuovo, lo stesso Dropbox ───────── */
function telefono(dbx) {
  var t = { avvisi: [], online: true };
  var cursori = {};
  var ctx = {
    console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, structuredClone: structuredClone, URLSearchParams: URLSearchParams,
    AbortController: AbortController, TextEncoder: TextEncoder, Date: Date, indexedDB: fakeIDB(), VERSIONE_APP: '3.6.0',
    navigator: { get onLine() { return t.online; } },
    fetch: function (url, o) {
      o = o || {};
      var risposta = function (st, corpo) { return Promise.resolve({ ok: st === 200, status: st, json: function () { return Promise.resolve(corpo); }, text: function () { return Promise.resolve(JSON.stringify(corpo)); } }); };
      if (/files\/upload/.test(url)) {
        var r = dbx.upload(JSON.parse(o.headers['Dropbox-API-Arg']), o.body);
        if (r.rete) return Promise.reject(new TypeError('Failed to fetch'));
        if (r.conflitto) return risposta(409, { error_summary: 'path/conflict/file/..', error: { '.tag': 'path', reason: { '.tag': 'conflict' } } });
        return risposta(200, { path_display: r.path });
      }
      if (/files\/list_folder$/.test(url) || /list_folder\/continue$/.test(url)) {
        var b = JSON.parse(o.body), resto;
        if (b.cursor) resto = cursori[b.cursor];
        else { dbx.elenchi++; resto = dbx.elenco(b.path); if (resto === null) return risposta(409, { error_summary: 'path/not_found/..' }); }
        var pag = resto.slice(0, 2), dopo = resto.slice(2), cur = dopo.length ? 'c' + Math.random() : '';   // pagine da 2: si prova anche «continue»
        if (cur) cursori[cur] = dopo;
        return risposta(200, { entries: pag.map(function (n) { return { '.tag': 'file', name: n }; }), has_more: !!cur, cursor: cur });
      }
      if (/df-rilievo-caricato/.test(url)) { t.avvisi.push(JSON.parse(o.body)); return risposta(200, { ok: true }); }
      return Promise.reject(new Error('fetch inatteso: ' + url));
    }
  };
  vm.createContext(ctx); vm.runInContext(src, ctx, { filename: 'dbx.js' });
  t.D = ctx.DFDropbox; t.db = ctx.DFStore.store;
  t.pronto = ctx.DFStore.kvSet('dbx', { refresh: 'r', key: 'k', access: 'a', exp: Date.now() + 3600000 });
  /* come mettiInCoda (app.js): i file dicono solo cosa viene prima e dopo il nome; «scelta» è la risposta alla domanda */
  t.salva = async function (id, o) {
    o = o || {};
    var cart = o.cartella || LEAD, base = 'zzz_Prova_' + (o.data || '2026-11-27'), testo = id + '|' + (o.testo || 'misure');
    var prec = await t.db.get('invii', id), coda = await t.db.get('outbox', id);
    var piano = t.D.pianoInvio(prec, coda, cart);
    var f = function (chiave, pre, post) { return { chiave: chiave, pre: pre, post: post, dati: Buffer.from(testo), fatto: false }; };
    var files = [f('pdf', 'Rilievo_', '.pdf'), f('json', 'dati_', '.json')].concat((o.foto || ['Pos01_foto1']).map(function (n) { return f('foto:' + n, 'Foto_', '/' + n + '.jpg'); }));
    var voce = { id: id, schema: 2, cliente: 'zzz Prova', destType: o.destType || 'lead', cartella: cart, base: base, createdAt: Date.now() + (t.n = (t.n || 0) + 1), versione: o.versione || Date.now(), impronta: testo, files: files, tentativi: 0 };
    if (o.scelta === 'aggiorna' && piano.tipo === 'gia' && piano.aggiorna) voce.aggiorna = piano.aggiorna;
    await t.db.put('outbox', voce); await t.D.aggiornaInvio(id, { stato: 'in_coda', cartella: cart });
    return piano;
  };
  t.giro = function () { return t.D.svuotaCoda('prova'); };
  t.invio = function (id) { return t.db.get('invii', id); };
  return t;
}

var pass = 0, fail = 0;
function ck(ok, nome, dett) { if (ok) pass++; else { fail++; console.log('FAIL: ' + nome + (dett ? '  → ' + dett : '')); } }
function eq(a, b, nome) { ck(JSON.stringify(a) === JSON.stringify(b), nome, 'ottenuto ' + JSON.stringify(a) + ', atteso ' + JSON.stringify(b)); }
var N = 'zzz_Prova_2026-11-27';
function tre(b) { return ['Foto_' + b + '/Pos01_foto1.jpg', 'Rilievo_' + b + '.pdf', 'dati_' + b + '.json']; }

/* come legge chi sta sul VPS (ingresso/lavora.py lead_richiesta, ingresso/ddt.py rilievo_in), riscritto qui per controllare che il nome nuovo non li rompa */
function ddtRilievo(nomi) {
  var dati = nomi.filter(function (f) { var b = f.split('/').pop(); return b.indexOf('dati_') === 0 && /\.json$/i.test(f); });
  var chiave = function (f) { var m = f.match(/\d{4}-\d{2}-\d{2}/g); return m ? m[m.length - 1] : ''; };
  return dati.map(function (f, i) { return [chiave(f), i, f]; }).sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]; }).pop()[2];   // sorted() stabile, l'ultimo
}
function pdfDaDati(nomeDati) { return 'Rilievo_' + nomeDati.slice('dati_'.length, -'.json'.length) + '.pdf'; }   // lavora.py: il PDF si ricava dal nome dei dati

(async function () {
  var X, t, t2, r, inv, p;

  /* 1. il primo rilievo del cliente: il nome di sempre, in una cartella che non esiste ancora */
  X = dropboxFinto(); t = telefono(X); await t.pronto;
  p = await t.salva('A', { testo: 'porta 2 ante 1050x2230' }); eq(p.tipo, 'nuovo', '1 mai mandato: nuovo');
  r = await t.giro(); inv = await t.invio('A');
  eq(r.inviati, 1, '1 inviato'); eq(X.nomi(LEAD), tre(N), '1 nomi senza numero');
  eq(inv.numero, 1, '1 numero 1'); eq(inv.nomeBase, N, '1 nomeBase'); eq(inv.percorsi.json, LEAD + '/dati_' + N + '.json', '1 percorso dei dati');
  eq(t.avvisi.length, 1, '1 la macchina è avvisata'); eq(t.avvisi[0].dati, LEAD + '/dati_' + N + '.json', '1 avviso: percorso dei dati');

  /* 2. un rilievo NUOVO dello stesso cliente nello stesso giorno: _2 su PDF, dati e cartella foto; il primo intatto */
  await t.salva('B', { testo: 'finestra 1200x1400' }); r = await t.giro(); inv = await t.invio('B');
  eq(X.nomi(LEAD), tre(N).concat(tre(N + '_2')).sort(), '2 il secondo accanto al primo, con _2 su tutti e tre');
  eq(X.leggi(LEAD + '/dati_' + N + '.json'), 'A|porta 2 ante 1050x2230', '2 i dati del primo sono quelli di prima');
  eq(X.leggi(LEAD + '/Foto_' + N + '/Pos01_foto1.jpg'), 'A|porta 2 ante 1050x2230', '2 la foto del primo è quella di prima');
  eq(X.leggi(LEAD + '/Foto_' + N + '_2/Pos01_foto1.jpg'), 'B|finestra 1200x1400', '2 la foto del secondo sta nella sua cartella');
  eq(inv.numero, 2, '2 numero 2'); eq(X.sovrascritti.length, 0, '2 niente sovrascritto'); eq(X.rinominati.length, 0, '2 nessun « (1)» di Dropbox');
  eq(t.avvisi[1].dati, LEAD + '/dati_' + N + '_2.json', '2 avviso: dati col _2'); eq(t.avvisi[1].pdf, LEAD + '/Rilievo_' + N + '_2.pdf', '2 avviso: PDF col _2');
  eq(pdfDaDati(t.avvisi[1].dati.split('/').pop()), t.avvisi[1].pdf.split('/').pop(), '2 il PDF si ricava dal nome dei dati (come fa lavora.py)');
  eq(ddtRilievo(X.nomi(LEAD)), 'dati_' + N + '_2.json', '2 il DDT prende l\'ultimo (_2)');
  /* 2b. il terzo → _3; uno di un altro giorno → senza numero */
  await t.salva('C', { testo: 'grata' }); await t.giro(); ck(X.ha(LEAD + '/dati_' + N + '_3.json') && X.ha(LEAD + '/Rilievo_' + N + '_3.pdf') && X.ha(LEAD + '/Foto_' + N + '_3/Pos01_foto1.jpg'), '2b il terzo prende _3');
  await t.salva('D', { testo: 'giorno dopo', data: '2026-11-28' }); await t.giro(); ck(X.ha(LEAD + '/dati_zzz_Prova_2026-11-28.json'), '2b un altro giorno: senza numero');
  eq(ddtRilievo(X.nomi(LEAD)), 'dati_zzz_Prova_2026-11-28.json', '2b il DDT prende la data più alta');
  eq(X.sovrascritti.length, 0, '2b ancora niente sovrascritto');

  /* 3. lo STESSO rilievo cambiato e rimandato, risposta «È un altro rilievo» (in app.js diventa un id nuovo): resta accanto */
  X = dropboxFinto(); t = telefono(X); await t.pronto;
  await t.salva('A', { testo: 'porta 2 ante 1050x2230' }); await t.giro();
  p = await t.salva('A', { testo: 'niente' }); eq(p.tipo, 'gia', '3 già mandato: l\'app deve chiedere'); eq(p.dove, 'dropbox', '3 è su Dropbox'); eq(p.impronta, 'A|porta 2 ante 1050x2230', '3 impronta di quello mandato');
  await t.db.del('outbox', 'A'); await t.D.aggiornaInvio('A', { stato: 'inviato' });   // (la voce di prova appena messa si toglie: serviva solo il piano)
  await t.salva('A2', { testo: 'porta 1 anta 990x2190' }); await t.giro();
  eq(X.nomi(LEAD), tre(N).concat(tre(N + '_2')).sort(), '3 «altro rilievo»: accanto al primo');
  eq(X.leggi(LEAD + '/dati_' + N + '.json'), 'A|porta 2 ante 1050x2230', '3 il primo non è stato toccato'); eq(X.sovrascritti.length, 0, '3 niente sovrascritto');

  /* 4. lo STESSO rilievo, risposta «Correggo quello»: riscrive i SUOI tre file e nient'altro; una foto in più va nella sua cartella */
  p = await t.salva('A', { testo: 'porta 2 ante 1060x2230 corretta', scelta: 'aggiorna', foto: ['Pos01_foto1', 'Pos02_foto1'] }); await t.giro(); inv = await t.invio('A');
  eq(X.leggi(LEAD + '/dati_' + N + '.json'), 'A|porta 2 ante 1060x2230 corretta', '4 dati corretti nello stesso file');
  eq(X.sovrascritti.map(function (s) { return s.p.slice(LEAD.length + 1); }).sort(), tre(N), '4 riscritti solo i tre file di quel rilievo');
  ck(X.sovrascritti.every(function (s) { return s.di === 'A' && s.era === 'A'; }), '4 riscritti solo file suoi');
  ck(X.ha(LEAD + '/Foto_' + N + '/Pos02_foto1.jpg'), '4 la foto nuova nella cartella del rilievo corretto'); eq(inv.numero, 1, '4 resta il n. 1');
  eq(X.leggi(LEAD + '/dati_' + N + '_2.json'), 'A2|porta 1 anta 990x2190', '4 l\'altro rilievo non è stato toccato');
  /* 4b. «Correggo» sul n. 2: resta il n. 2 */
  X.sovrascritti.length = 0;
  await t.salva('A2', { testo: 'porta 1 anta 995x2190', scelta: 'aggiorna' }); await t.giro(); inv = await t.invio('A2');
  eq(X.leggi(LEAD + '/dati_' + N + '_2.json'), 'A2|porta 1 anta 995x2190', '4b corretto il n. 2'); eq(inv.numero, 2, '4b resta il n. 2'); eq(inv.nomeBase, N + '_2', '4b nomeBase col _2');
  ck(X.sovrascritti.every(function (s) { return s.di === 'A2' && s.era === 'A2'; }), '4b riscritti solo file suoi'); ck(!X.ha(LEAD + '/dati_' + N + '_3.json'), '4b nessun _3');

  /* 5. senza linea: salvato, cambiato, «altro rilievo» → arrivano tutti e due */
  X = dropboxFinto(); t = telefono(X); await t.pronto;
  await t.salva('A', { testo: 'primo senza linea' });
  p = await t.salva('A', { testo: 'x' }); eq(p.dove, 'coda', '5 già in coda: l\'app deve chiedere'); eq(p.aggiorna, null, '5 del primo non è ancora salito niente');
  await t.salva('A', { testo: 'primo senza linea' });   // (rimessa com'era)
  await t.salva('A2', { testo: 'secondo senza linea' }); r = await t.giro();
  eq(r.inviati, 2, '5 partono tutti e due'); eq(X.leggi(LEAD + '/dati_' + N + '.json'), 'A|primo senza linea', '5 il primo col nome senza numero'); eq(X.leggi(LEAD + '/dati_' + N + '_2.json'), 'A2|secondo senza linea', '5 il secondo col _2');
  /* 5b. senza linea, «Correggo quello»: parte solo la versione corretta, col nome senza numero */
  X = dropboxFinto(); t = telefono(X); await t.pronto;
  await t.salva('A', { testo: 'prima versione' }); await t.salva('A', { testo: 'versione corretta', scelta: 'aggiorna' }); r = await t.giro();
  eq(X.nomi(LEAD), tre(N), '5b un rilievo solo'); eq(X.leggi(LEAD + '/dati_' + N + '.json'), 'A|versione corretta', '5b quello corretto');

  /* 6. la linea cade a metà: al giro dopo il rilievo continua con lo STESSO numero (non scambia il suo PDF per quello di un altro) */
  X = dropboxFinto(); t = telefono(X); await t.pronto; X.metti(LEAD + '/dati_' + N + '.json', 'altri|già lì'); X.metti(LEAD + '/Rilievo_' + N + '.pdf', 'altri|già lì');
  X.cade = function (arg) { return /dati_/.test(arg.path); };
  await t.salva('A', { testo: 'a metà' }); r = await t.giro(); inv = await t.invio('A');
  eq(r.codice, 'rete', '6 linea caduta'); eq(inv.stato, 'in_coda', '6 resta in coda'); ck(X.ha(LEAD + '/Rilievo_' + N + '_2.pdf') && !X.ha(LEAD + '/dati_' + N + '_2.json'), '6 è salito solo il PDF, col _2');
  X.cade = null; r = await t.giro();
  eq(r.inviati, 1, '6 al giro dopo parte'); ck(X.ha(LEAD + '/dati_' + N + '_2.json') && !X.ha(LEAD + '/Rilievo_' + N + '_3.pdf'), '6 stesso numero, nessun _3'); eq(X.leggi(LEAD + '/dati_' + N + '.json'), 'altri|già lì', '6 quello che c\'era è intatto');
  /* 6b. a metà, poi cambiato e «Correggo quello»: il PDF già salito viene riscritto, i dati salgono con lo stesso numero */
  X = dropboxFinto(); t = telefono(X); await t.pronto; X.cade = function (arg) { return /dati_/.test(arg.path); };
  await t.salva('A', { testo: 'a metà' }); await t.giro(); X.cade = null;
  p = await t.salva('A', { testo: 'a metà, corretto', scelta: 'aggiorna' }); eq(p.aggiorna && p.aggiorna.base, N, '6b la correzione riparte dal nome già preso');
  await t.giro(); eq(X.nomi(LEAD), tre(N), '6b un rilievo solo'); eq(X.leggi(LEAD + '/Rilievo_' + N + '.pdf'), 'A|a metà, corretto', '6b PDF corretto'); eq(X.leggi(LEAD + '/dati_' + N + '.json'), 'A|a metà, corretto', '6b dati corretti');

  /* 7. due telefoni nello stesso momento: il nome viene preso da un altro fra l'elenco e il caricamento → un altro numero, mai sopra */
  X = dropboxFinto(); t = telefono(X); await t.pronto;
  var fatto = false; X.prima = function (arg) { if (!fatto && /Rilievo_/.test(arg.path)) { fatto = true; X.metti(LEAD + '/Rilievo_' + N + '.pdf', 'altro|telefono di un collega'); X.metti(LEAD + '/dati_' + N + '.json', 'altro|telefono di un collega'); } };
  await t.salva('A', { testo: 'il mio' }); r = await t.giro(); inv = await t.invio('A');
  eq(r.inviati, 1, '7 inviato'); eq(inv.numero, 2, '7 ha preso il _2'); eq(X.leggi(LEAD + '/Rilievo_' + N + '.pdf'), 'altro|telefono di un collega', '7 il PDF del collega è intatto'); eq(X.leggi(LEAD + '/dati_' + N + '_2.json'), 'A|il mio', '7 il mio col _2');
  eq(X.sovrascritti.length, 0, '7 niente sovrascritto'); eq(X.elenchi, 2, '7 la cartella è stata riletta');
  /* 7b. il nome dei dati viene preso DOPO che il mio PDF è salito: Dropbox aggiunge « (1)», niente sopra */
  X = dropboxFinto(); t = telefono(X); await t.pronto;
  fatto = false; X.prima = function (arg) { if (!fatto && /dati_/.test(arg.path)) { fatto = true; X.metti(LEAD + '/dati_' + N + '.json', 'altro|collega'); } };
  await t.salva('A', { testo: 'il mio' }); r = await t.giro();
  eq(r.inviati, 1, '7b inviato'); eq(X.leggi(LEAD + '/dati_' + N + '.json'), 'altro|collega', '7b i dati del collega intatti'); eq(X.leggi(LEAD + '/dati_' + N + ' (1).json'), 'A|il mio', '7b i miei con « (1)»'); eq(X.sovrascritti.length, 0, '7b niente sovrascritto');

  /* 8. quello che conta come «nome già preso»: basta uno dei tre (anche solo la cartella delle foto), maiuscole comprese */
  X = dropboxFinto(); t = telefono(X); await t.pronto; X.metti(LEAD + '/Foto_' + N + '/Pos01_foto1.jpg', 'altri|foto');
  await t.salva('A'); await t.giro(); ck(X.ha(LEAD + '/dati_' + N + '_2.json'), '8 c\'è solo la cartella foto del primo: _2'); eq(X.leggi(LEAD + '/Foto_' + N + '/Pos01_foto1.jpg'), 'altri|foto', '8 la foto che c\'era è intatta');
  X = dropboxFinto(); t = telefono(X); await t.pronto; X.metti(LEAD + '/DATI_' + N.toUpperCase() + '.JSON', 'altri|maiuscole'); X.metti(LEAD + '/Rilievo_' + N + '_2.pdf', 'altri|n2');
  await t.salva('A'); await t.giro(); ck(X.ha(LEAD + '/dati_' + N + '_3.json'), '8 maiuscole e _2 già preso: _3');
  X = dropboxFinto(); t = telefono(X); await t.pronto; X.metti(LEAD + '/Rilievo_' + N + ' (1).pdf', 'altri|vecchio rinominato da Dropbox'); X.metti(LEAD + '/preventivo.pdf', 'altri|x'); X.metti(LEAD + '/nota.txt', 'altri|x');
  await t.salva('A'); await t.giro(); ck(X.ha(LEAD + '/dati_' + N + '.json'), '8 altri file nella cartella non contano (elenco su più pagine)');

  /* 9. un rilievo mandato con la 3.5 (senza nomeBase né impronta): «Correggo quello» riscrive i suoi file, anche se Dropbox li aveva chiamati « (1)» */
  X = dropboxFinto(); t = telefono(X); await t.pronto;
  var vecchi = { pdf: LEAD + '/Rilievo_' + N + ' (1).pdf', json: LEAD + '/dati_' + N + ' (1).json', 'foto:Pos01_foto1': LEAD + '/Foto_' + N + '/Pos01_foto1.jpg' };
  Object.keys(vecchi).forEach(function (k) { X.metti(vecchi[k], 'V|della 3.5', 'V'); });
  await t.D.aggiornaInvio('V', { stato: 'inviato', cartella: LEAD, versione: 5, percorsi: vecchi, inviatoIl: 1 });
  p = await t.salva('V', { testo: 'corretto con la 3.6', scelta: 'aggiorna' });
  eq(p.tipo, 'gia', '9 riconosciuto come già mandato'); eq(p.impronta, '', '9 senza impronta (l\'app guarda la data di modifica)'); eq(p.aggiorna.base, N + ' (1)', '9 nome ricavato dal percorso');
  await t.giro(); eq(X.leggi(vecchi.json), 'V|corretto con la 3.6', '9 dati corretti nello stesso file'); eq(X.nomi(LEAD).length, 3, '9 nessun file in più');
  /* 9b. mandato in un'altra cartella (lead → commessa): è un rilievo nuovo per quella cartella */
  p = await t.salva('V', { testo: 'in commessa', cartella: '/Ufficio/COMMESSE/Commesse Installazioni 2026/C99-ZZZ Prova', destType: 'commessa' });
  eq(p.tipo, 'nuovo', '9b altra cartella: nuovo'); await t.giro(); ck(X.ha('/Ufficio/COMMESSE/Commesse Installazioni 2026/C99-ZZZ Prova/dati_' + N + '.json'), '9b nome senza numero nella commessa');

  /* 10. una voce rimasta in coda dalla 3.5 (porta già percorso e modo): parte come prima */
  X = dropboxFinto(); t = telefono(X); await t.pronto;
  await t.db.put('outbox', { id: 'Q', cliente: 'zzz Prova', cartella: LEAD, createdAt: 1, versione: 1, tentativi: 0, files: [
    { chiave: 'pdf', nome: 'Rilievo_' + N + '.pdf', path: LEAD + '/Rilievo_' + N + '.pdf', modo: 'add', dati: Buffer.from('Q|coda 3.5'), fatto: false },
    { chiave: 'json', nome: 'dati_' + N + '.json', path: LEAD + '/dati_' + N + '.json', modo: 'add', dati: Buffer.from('Q|coda 3.5'), fatto: false }] });
  r = await t.giro(); eq(r.inviati, 1, '10 la voce della 3.5 parte'); ck(X.ha(LEAD + '/dati_' + N + '.json'), '10 col suo nome'); eq(X.elenchi, 0, '10 senza elenco della cartella');

  /* 11. la cartella non si riesce a leggere: niente caricamento alla cieca, resta in coda */
  X = dropboxFinto(); t = telefono(X); await t.pronto; X.elenco = function () { throw new Error('giù'); };
  await t.salva('A'); r = await t.giro(); inv = await t.invio('A');
  ck(!!r.errore, '11 errore segnalato'); eq(X.file.size, 0, '11 niente caricato'); ck(inv.stato === 'in_coda' || inv.stato === 'errore', '11 resta da mandare', inv.stato); eq(await t.db.count('outbox'), 1, '11 la voce è ancora in coda');

  console.log((fail ? 'FALLITO' : 'OK') + ': ' + pass + '/' + (pass + fail) + (fail ? ' (' + fail + ' falliti)' : ''));
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error('ERRORE del banco:', e); process.exit(2); });
