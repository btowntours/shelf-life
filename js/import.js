/* Shelf Life importers: turn a Goodreads export, a StoryGraph export, any CSV, or a pasted list
   into book rows. Every book comes out in one shape:
   { d:'YYYY-MM-DD' or '', t, a, s (series), n (number in series), r (0-10, 0 = DNF) or null,
     st:'Read'|'Reading'|'Want to read'|'DNF', v (review), p (pages), y (year published),
     f (favorite 1/0), isbn, src } */
(function (root) {
  'use strict';

  /* A CSV reader that copes with quotes, commas and line breaks inside fields, and Excel's ="0441" ISBNs */
  function parseCSV(text) {
    text = String(text || '').replace(/^﻿/, '');
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(r => r.some(x => String(x).trim() !== ''));
  }
  const clean = v => String(v == null ? '' : v).replace(/^="?|"$/g, '').trim();
  const num = v => { const n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : null; };

  /* "The Fall of Koli (The Rampart Trilogy, #3)" -> title, series, number */
  function splitSeries(title) {
    const m = String(title).match(/^(.*?)\s*\(([^()]*?),?\s*#\s*([\d.\-–]+)\)\s*$/);
    if (m) return { t: m[1].trim(), s: m[2].replace(/,\s*$/, '').trim(), n: m[3].replace('–', '-') };
    return { t: String(title).trim() };
  }

  /* Dates in many shapes -> YYYY-MM-DD (or '' if unknown) */
  function isoDate(v) {
    v = clean(v); if (!v) return '';
    let m = v.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = v.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
    if (m) { let y = m[3]; if (y.length === 2) y = (+y > 50 ? '19' : '20') + y; return y + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0'); }
    m = v.match(/^(\d{4})$/); if (m) return m[1] + '-01-01';
    const d = new Date(v); if (!isNaN(d)) return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return '';
  }
  function status(v) {
    v = String(v || '').toLowerCase();
    if (/did.?not.?finish|dnf|abandon/.test(v)) return 'DNF';
    if (/current|reading now|^reading$|in.?progress/.test(v)) return 'Reading';
    if (/to.?read|want|wish|tbr|planned/.test(v)) return 'Want to read';
    return 'Read';
  }
  const lc = r => r.map(h => clean(h).toLowerCase());
  function col(hdr, ...names) { for (const n of names) { const i = hdr.indexOf(n); if (i >= 0) return i; } for (const n of names) { const i = hdr.findIndex(h => h.includes(n)); if (i >= 0) return i; } return -1; }

  function fromGoodreads(rows) {
    const h = lc(rows[0]), C = n => col(h, ...n);
    const iT = C(['title']), iA = C(['author']), iR = C(['my rating']), iP = C(['number of pages']), iY = C(['original publication year']),
      iY2 = C(['year published']), iD = C(['date read']), iDA = C(['date added']), iS = C(['exclusive shelf']), iShelves = C(['bookshelves']),
      iV = C(['my review']), i13 = C(['isbn13']), i10 = C(['isbn']);
    return rows.slice(1).map(r => {
      const sp = splitSeries(clean(r[iT])), shelves = (clean(r[iShelves]) + ',' + clean(r[iS])).toLowerCase();
      let st = status(clean(r[iS])); if (/did-not-finish|dnf|abandoned/.test(shelves)) st = 'DNF';
      const stars = num(r[iR]);
      return finish({ ...sp, a: clean(r[iA]), r: st === 'DNF' ? 0 : (stars ? stars * 2 : null), st,
        d: isoDate(r[iD]) || (st === 'Read' ? '' : ''), added: isoDate(r[iDA]), v: clean(r[iV]).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''),
        p: num(r[iP]), y: num(r[iY]) || num(r[iY2]), f: /favou?rite/.test(shelves) ? 1 : 0,
        isbn: clean(r[i13]) || clean(r[i10]), src: 'Goodreads' });
    });
  }
  function fromStoryGraph(rows) {
    const h = lc(rows[0]), C = n => col(h, ...n);
    const iT = C(['title']), iA = C(['authors', 'author']), iR = C(['star rating']), iS = C(['read status']), iD = C(['last date read', 'dates read']),
      iDA = C(['date added']), iV = C(['review']), iI = C(['isbn/uid', 'isbn']), iF = C(['favorite', 'favourite']);
    return rows.slice(1).map(r => {
      const sp = splitSeries(clean(r[iT])), st = status(clean(r[iS])), stars = num(r[iR]);
      const d = clean(r[iD]).split(/[-–]\s*(?=\d{4})|,/).pop();
      return finish({ ...sp, a: clean(r[iA]).split(',')[0].trim(), r: st === 'DNF' ? 0 : (stars ? stars * 2 : null), st,
        d: isoDate(d), added: isoDate(r[iDA]), v: clean(r[iV]), isbn: /^\d{10,13}$/.test(clean(r[iI])) ? clean(r[iI]) : '',
        f: /yes|true|1/i.test(clean(r[iF])) ? 1 : 0, src: 'StoryGraph' });
    });
  }
  /* Any spreadsheet: guess the columns from their headings */
  function fromGeneric(rows) {
    const h = lc(rows[0]), C = n => col(h, ...n);
    const iT = C(['title', 'book', 'name']), iA = C(['author', 'by', 'writer']), iR = C(['rating', 'score', 'stars']), iS = C(['status', 'shelf', 'state']),
      iD = C(['date read', 'finished', 'date', 'read on', 'completed']), iV = C(['review', 'notes', 'comment', 'thoughts']), iSe = C(['series']),
      iN = C(['#', 'number', 'book no', 'volume']), iP = C(['pages', 'page count', 'length']), iY = C(['published', 'year', 'pub']),
      iI = C(['isbn13', 'isbn']), iF = C(['favorite', 'favourite', 'fav']);
    // a second ratings column out of 5 (like "Goodreads ★") fills in books the main rating column leaves blank
    const iR2 = h.findIndex((x, i) => i !== iR && /★|stars|goodreads/.test(x) && rows.slice(1).every(r => (num(r[i]) || 0) <= 5));
    if (iT < 0) return [];
    // ratings: if every rating is 5 or less, treat them as stars out of 5
    const rs = rows.slice(1).map(r => num(r[iR])).filter(x => x !== null && x > 0), outOf5 = rs.length && Math.max(...rs) <= 5;
    return rows.slice(1).map(r => {
      const raw = clean(r[iR]), sp = iSe >= 0 && clean(r[iSe]) ? { t: clean(r[iT]), s: clean(r[iSe]), n: clean(r[iN]) } : splitSeries(clean(r[iT]));
      let st = iS >= 0 ? status(clean(r[iS])) : 'Read'; if (/dnf/i.test(raw)) st = 'DNF';
      let s = num(raw); if (s !== null && outOf5) s *= 2; if (s === 0) s = null;
      if (s === null && iR2 >= 0 && num(r[iR2])) s = num(r[iR2]) * 2;
      return finish({ ...sp, a: clean(r[iA]), r: st === 'DNF' ? 0 : s, st, d: isoDate(r[iD]), v: clean(r[iV]),
        p: num(r[iP]), y: num(r[iY]) && num(r[iY]) > 1000 ? num(r[iY]) : (isoDate(r[iY]) || '').slice(0, 4) * 1 || null,
        isbn: clean(r[iI]).replace(/[^0-9X]/gi, ''), f: iF >= 0 && /^(y|yes|true|1|x|★)/i.test(clean(r[iF])) ? 1 : 0, src: 'Spreadsheet' });
    });
  }
  /* One book per line: "Title by Author", "Title - Author", "Title, Author" or just a title */
  function fromList(text) {
    return String(text || '').split(/\r?\n/).map(l => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean).map(l => {
      let t = l, a = '';
      const m = l.match(/^(.*?)\s+(?:by|–|—|-)\s+(.+)$/i) || (/\(.*#.*\)\s*$/.test(l) ? null : l.match(/^(.*?),\s*([^,]+)$/));
      if (m) { t = m[1]; a = m[2]; }
      return finish({ ...splitSeries(t), a: a.trim(), r: null, st: 'Read', d: '', src: 'List' });
    });
  }
  function finish(b) {
    b.t = String(b.t || '').trim(); b.a = String(b.a || '').replace(/\s+/g, ' ').trim();
    if (b.r !== null && b.r !== undefined) b.r = Math.max(0, Math.min(10, Math.round(b.r * 100) / 100));
    if (b.p) b.p = Math.round(b.p); if (b.y) b.y = Math.round(b.y);
    return b;
  }

  /* Which service made this file? */
  function detect(rows) {
    const h = lc(rows[0] || []).join('|');
    if (/exclusive shelf/.test(h) && /my rating/.test(h)) return 'goodreads';
    if (/read status/.test(h) && /star rating/.test(h)) return 'storygraph';
    return 'generic';
  }
  const NAMES = { goodreads: 'Goodreads', storygraph: 'StoryGraph', generic: 'your spreadsheet' };
  function importText(text, hint) {
    if (hint === 'list') return { kind: 'list', name: 'your list', books: fromList(text).filter(b => b.t) };
    const rows = parseCSV(text);
    if (rows.length < 2) {
      // Not a CSV with a heading row: treat it as a pasted list
      return { kind: 'list', name: 'your list', books: fromList(text).filter(b => b.t) };
    }
    const kind = detect(rows);
    const books = (kind === 'goodreads' ? fromGoodreads(rows) : kind === 'storygraph' ? fromStoryGraph(rows) : fromGeneric(rows)).filter(b => b.t);
    return { kind, name: NAMES[kind], books };
  }
  /* Drop exact repeats (same title, author and date) */
  function dedupe(books) {
    const seen = new Set();
    return books.filter(b => { const k = (b.t + '|' + b.a + '|' + b.d + '|' + b.st).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  function summary(books) {
    const c = { Read: 0, Reading: 0, 'Want to read': 0, DNF: 0 };
    books.forEach(b => { c[b.st] = (c[b.st] || 0) + 1; });
    return { total: books.length, ...c, rated: books.filter(b => b.r).length, dated: books.filter(b => b.d).length,
      reviews: books.filter(b => b.v).length, series: books.filter(b => b.s).length, noAuthor: books.filter(b => !b.a).length };
  }

  const api = { parseCSV, splitSeries, isoDate, importText, dedupe, summary, fromList };
  if (typeof module !== 'undefined') module.exports = api; else root.ShelfImport = api;
})(this);
