/* Shelf Life importers: turn a Goodreads export, a StoryGraph export, any CSV, or a pasted list
   into book rows. Every book comes out in one shape:
   { d:'YYYY-MM-DD' or '', t, a, s (series), n (number in series), r (0-10, 0 = DNF) or null,
     st:'Read'|'Reading'|'Want to read'|'DNF', v (review), p (pages), y (year published),
     f (favorite 1/0), isbn, src } */
(function (root) {
  'use strict';

  /* A CSV reader that copes with quotes, commas and line breaks inside fields, and Excel's ="0441" ISBNs */
  /* keep: keep blank lines too (the Books and Skipped tabs, where a row's place in the file is its row number in the sheet) */
  function parseCSV(text, keep) {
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
    return keep ? rows : rows.filter(r => r.some(x => String(x).trim() !== ''));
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
  /* AQ (review M5): a month over 12 is never kept. 15/03/2023 is day-first; dayFirst = the whole column is (see dayFirstCol) */
  const okYMD = (y, mo, d) => +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31 ? y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0') : '';
  function isoDate(v, dayFirst) {
    v = clean(v); if (!v) return '';
    let m = v.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
    if (m) return okYMD(m[1], m[2], m[3]) || okYMD(m[1], m[3], m[2]) || m[1];
    m = v.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
    if (m) { let y = m[3]; if (y.length === 2) y = (+y > 50 ? '19' : '20') + y;
      const a = +m[1], b = +m[2];
      return (dayFirst || a > 12 ? okYMD(y, b, a) || okYMD(y, a, b) : okYMD(y, a, b) || okYMD(y, b, a)) || y; }
    m = v.match(/^(\d{4})$/); if (m) return m[1];
    const d = new Date(v); if (!isNaN(d)) return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return '';
  }
  function dayFirstCol(rows, i) {
    if (i < 0) return false;
    return rows.slice(1).some(r => { const m = clean(r[i]).match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.]\d{2,4}/); return m && +m[1] > 12 && +m[2] <= 12; });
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
    const rs = rows.slice(1).map(r => num(r[iR])).filter(x => x !== null && x > 0), outOf5 = rs.length && Math.max(...rs) <= 5, DF = dayFirstCol(rows, iD);
    return rows.slice(1).map(r => {
      const raw = clean(r[iR]), sp = iSe >= 0 && clean(r[iSe]) ? { t: clean(r[iT]), s: clean(r[iSe]), n: clean(r[iN]) } : splitSeries(clean(r[iT]));
      let st = iS >= 0 ? status(clean(r[iS])) : 'Read'; if (/dnf/i.test(raw)) st = 'DNF';
      let s = num(raw); if (s !== null && outOf5) s *= 2; if (s === 0) s = null;
      if (s === null && iR2 >= 0 && num(r[iR2])) s = num(r[iR2]) * 2;
      return finish({ ...sp, a: clean(r[iA]), r: st === 'DNF' ? 0 : s, st, d: isoDate(r[iD], DF), v: clean(r[iV]),
        p: num(r[iP]), y: num(r[iY]) && num(r[iY]) > 1000 ? num(r[iY]) : (isoDate(r[iY]) || '').slice(0, 4) * 1 || null,
        isbn: clean(r[iI]).replace(/[^0-9X]/gi, ''), f: iF >= 0 && /^(y|yes|true|1|x|★)/i.test(clean(r[iF])) ? 1 : 0, src: 'Spreadsheet' });
    });
  }
  /* One book per line: "Title by Author", "Title - Author", "Title, Author" or just a title */
  /* ink test 59: list numbers. "1 Dune", "#1 Dune", "No. 1 Dune", "1 - Dune", "1)\tDune". Only stripped when most lines carry one and
     they count up, so "1984", "11/22/63" or "2001: A Space Odyssey" in a plain list keep their numbers. */
  const NUMRE = /^\s*(?:#|no\.?\s*)?(\d{1,4})(?:\s*[.):\-–—]\s*|\s+)(?=\S)/i;
  function numbered(lines) {
    const ns = lines.map(l => { const m = l.match(NUMRE); return m ? +m[1] : null; }), hit = ns.filter(n => n !== null);
    if (hit.length < 2 || hit.length < lines.length * 0.6) return false;
    let up = 0; for (let i = 1; i < hit.length; i++) if (hit[i] === hit[i - 1] + 1) up++;
    return up >= (hit.length - 1) * 0.6;
  }
  function fromList(text) {
    let L = String(text || '').split(/\r?\n/).map(l => l.replace(/\t+/g, ' ').trim()).filter(Boolean);
    if (numbered(L)) L = L.map(l => l.replace(NUMRE, ''));
    return L.map(l => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean).map(l => {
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

  /* Libby's Timeline export (Shelf → Timeline → Actions → Export Timeline), as Data (json) or a spreadsheet (csv).
     JSON: { timeline: [ { title: { text }, author, isbn, activity, timestamp (ms), cover: { format, url } } ] }.
     Libby only knows what you borrowed, so every borrowed book comes out as Read (the import screen lets you change each),
     and books you only put on hold come out as TBR. b.lib = { fm: 'ebook'|'audiobook', n: times borrowed, held: hold only } */
  function libbyEvents(text) {
    const t = String(text || '').replace(/^\uFEFF/, '').trim();
    if (t[0] === '{' || t[0] === '[') {
      let j; try { j = JSON.parse(t); } catch (e) { return null; }
      const list = Array.isArray(j) ? j : (j.timeline || []);
      if (!Array.isArray(list) || !list.length || !list.some(x => x && x.activity)) return null;
      return list.map(x => ({ t: typeof x.title === 'object' && x.title ? x.title.text : x.title, a: x.author, isbn: x.isbn, act: x.activity,
        when: x.timestamp, fm: (x.cover && x.cover.format) || x.format || '', img: (x.cover && x.cover.url) || '' }));
    }
    const rows = parseCSV(t); if (rows.length < 2) return null;
    const h = lc(rows[0]); if (!(h.includes('activity') && h.includes('timestamp'))) return null;
    const C = n => col(h, n), iT = C('title'), iA = C('author'), iI = C('isbn'), iAc = C('activity'), iW = C('timestamp'), iF = C('format'), iC = C('cover');
    return rows.slice(1).map(r => ({ t: clean(r[iT]), a: clean(r[iA]), isbn: clean(r[iI]), act: clean(r[iAc]), when: clean(r[iW]), fm: iF >= 0 ? clean(r[iF]) : '', img: iC >= 0 ? clean(r[iC]) : '' }));
  }
  /* v19: Libby's other exports.
     Reading Journey (a title's Reading Journey → Actions → Export Reading Data → Data): { readingJourney: { title: { text }, author, isbn, cover: { url, format } },
       circulation: [ { activity, timestamp } ], highlights: [ { quote, note, chapter, timestamp } ], notes?, bookmarks }
     Tag (Tags → a tag → Actions → Export Tag): the titles saved to one tag, as Data (json) or a spreadsheet (csv). The tag's name comes from
     the file if it says, or from the file name (libbytag-beach-reads.csv → beach-reads).
     libbyFile → { kind: 'timeline', ev } | { kind: 'journey', ev, j: { t, a, isbn, hl: [ { q, n, ch } ] } } | { kind: 'tag', ev, tag: { name, n } } | null */
  const titleText = x => typeof x === 'object' && x ? (x.text || x.title || '') : (x || '');
  const authorText = x => Array.isArray(x) ? x.map(y => typeof y === 'object' && y ? y.name || y.text || '' : y).filter(Boolean).join(', ') : typeof x === 'object' && x ? x.name || x.text || '' : (x || '');
  function tagName(j, file) {
    let n = '';
    if (j) { const tg = j.tag; n = typeof tg === 'string' ? tg : tg && typeof tg === 'object' ? (tg.name || tg.text || tg.title || '') : (j.tagName || j.name || ''); }
    if (!n && file) n = String(file).replace(/\.[a-z0-9]+$/i, '').replace(/^libby[\s_-]*tag[\s_-]*/i, '').replace(/^libby[\s_-]*/i, '').replace(/[\s_-]*\(\d+\)$/, '');
    return String(n || '').trim();
  }
  function libbyFile(text, file) {
    const t = String(text || '').replace(/^﻿/, '').trim();
    const tl = libbyEvents(t); if (tl) return { kind: 'timeline', ev: tl };
    if (t[0] === '{' || t[0] === '[') {
      let j; try { j = JSON.parse(t); } catch (e) { return null; }
      if (j && j.readingJourney) {
        const rj = j.readingJourney, ti = clean(titleText(rj.title)), au = clean(authorText(rj.author)), isbn = clean(rj.isbn).replace(/[^0-9X]/gi, ''),
          img = rj.cover && rj.cover.url || '', fm = rj.cover && rj.cover.format || '';
        if (!ti) return null;
        let ev = (j.circulation || []).map(c => ({ t: ti, a: au, isbn, act: c.activity || c.action || '', when: c.timestamp || c.date || '', fm, img }));
        if (!ev.some(e => /borrow|return|checked|renew|loan/i.test(e.act))) ev.push({ t: ti, a: au, isbn, act: 'Borrowed', when: '', fm, img });
        const hl = [].concat(j.highlights || [], j.notes || []).map(h => ({ q: clean(h.quote || h.text || '').replace(/\s+/g, ' '), n: clean(h.note || h.comment || ''), ch: clean(h.chapter || ''), when: h.timestamp || 0 }))
          .filter(h => h.q || h.n).sort((x, y) => (+x.when || 0) - (+y.when || 0));
        return { kind: 'journey', ev, j: { t: ti, a: au, isbn, hl } };
      }
      const list = Array.isArray(j) ? j : [j.tagged, j.titles, j.items, j.tag && j.tag.titles, j.tag && j.tag.items].find(Array.isArray) || Object.values(j || {}).find(v => Array.isArray(v) && v.some(x => x && x.title));
      if (!Array.isArray(list) || !list.some(x => x && x.title)) return null;
      const name = tagName(Array.isArray(j) ? null : j, file);
      const ev = list.filter(x => x && x.title).map(x => ({ t: clean(titleText(x.title)), a: clean(authorText(x.author || x.creator || x.firstCreatorName)), isbn: clean(x.isbn), act: 'tagged',
        when: x.timestamp || x.tagged || '', fm: (x.cover && x.cover.format) || x.format || '', img: (x.cover && x.cover.url) || '' }));
      return { kind: 'tag', ev, tag: { name, n: ev.length } };
    }
    const rows = parseCSV(t); if (rows.length < 2) return null;
    const h = lc(rows[0]), C = n => col(h, n), iT = C('title'); if (iT < 0) return null;
    const iA = C('author'), iI = C('isbn'), iF = C('format'), iC = C('cover'), iTag = h.findIndex(x => /^tag/.test(x));
    const ev = rows.slice(1).map(r => ({ t: clean(r[iT]), a: iA >= 0 ? clean(r[iA]) : '', isbn: iI >= 0 ? clean(r[iI]) : '', act: 'tagged', when: '', fm: iF >= 0 ? clean(r[iF]) : '', img: iC >= 0 ? clean(r[iC]) : '' })).filter(e => e.t);
    if (!ev.length) return null;
    const name = (iTag >= 0 && clean(rows[1][iTag])) || tagName(null, file);
    return { kind: 'tag', ev, tag: { name, n: ev.length } };
  }
  /* A tag name as a #hashtag: "Beach Reads!" → beach-reads */
  const hashOf = n => { let x = String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
    if (x && !/^\p{L}/u.test(x)) x = 'libby-' + x; return x.slice(0, 40); };
  function whenIso(v) {
    if (typeof v === 'number' || /^\d{11,}$/.test(String(v || ''))) { const d = new Date(+v); return isNaN(d) ? '' : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    return isoDate(v);
  }
  function fromLibby(ev) {
    const g = new Map();
    ev.forEach(e => {
      const t = clean(e.t); if (!t || /magazine/i.test(e.fm)) return;
      const a = clean(e.a).split(/\s*(?:,|;|\band\b|&)\s*/)[0] || '';
      const k = t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + '|' + a.toLowerCase().replace(/[^a-z]+/g, '');
      let b = g.get(k); if (!b) g.set(k, b = { t, a, isbn: '', img: '', fm: '', bor: [], hold: [] });
      const d = whenIso(e.when), act = String(e.act || '').toLowerCase();
      if (/borrow|return|checked|renew|loan/.test(act)) b.bor.push({ d, ret: /return|checked/.test(act) }); else if (/hold|reserv|wish|tag|notify/.test(act)) { b.hold.push(d); if (/tag/.test(act)) b.tagged = 1; else b.realHold = 1; }
      const isbn = clean(e.isbn).replace(/[^0-9X]/gi, ''); if (isbn && !b.isbn) b.isbn = isbn;
      if (/^https:\/\//.test(clean(e.img)) && !b.img) b.img = clean(e.img);
      if (e.fm && (!b.fm || /audio/i.test(e.fm))) b.fm = /audio/i.test(e.fm) ? 'audiobook' : 'ebook';
    });
    const out = [];
    g.forEach(b => {
      if (!b.bor.length && !b.hold.length) return;
      const ds = (b.bor.some(x => x.ret) ? b.bor.filter(x => x.ret) : b.bor).map(x => x.d).filter(Boolean).sort();
      const held = !b.bor.length;
      out.push(finish({ ...splitSeries(b.t), a: b.a, r: null, st: held ? 'Want to read' : 'Read', d: held ? '' : (ds.pop() || ''), isbn: b.isbn, img: b.img,
        added: held ? (b.hold.filter(Boolean).sort()[0] || '') : '', src: 'Libby', lib: { fm: b.fm, n: b.bor.filter(x => !x.ret).length || (b.bor.length ? 1 : 0), held, tagOnly: held && !!b.tagged && !b.realHold } }));
    });
    return out.sort((x, y) => String(y.d).localeCompare(String(x.d)));
  }

  /* Which service made this file? */
  function detect(rows) {
    const h = lc(rows[0] || []).join('|');
    if (/exclusive shelf/.test(h) && /my rating/.test(h)) return 'goodreads';
    if (/read status/.test(h) && /star rating/.test(h)) return 'storygraph';
    return 'generic';
  }
  const NAMES = { goodreads: 'Goodreads', storygraph: 'StoryGraph', generic: 'your spreadsheet', libby: 'Libby' };
  /* ink test 59: Goodreads' export headings, for rows pasted without them */
  const GR_HEAD = ['Book Id', 'Title', 'Author', 'Author l-f', 'Additional Authors', 'ISBN', 'ISBN13', 'My Rating', 'Average Rating', 'Publisher', 'Binding',
    'Number of Pages', 'Year Published', 'Original Publication Year', 'Date Read', 'Date Added', 'Bookshelves', 'Bookshelves with positions', 'Exclusive Shelf',
    'My Review', 'Spoiler', 'Private Notes', 'Read Count', 'Owned Copies'];
  const grRow = r => r && r.length >= 19 && r.length <= 30 && /^\d+$/.test(String(r[0]).trim()) && /^[a-z0-9-]+$/i.test(String(r[18] || '').trim()) && String(r[1] || '').trim();
  const SG_HEAD = ['Title', 'Authors', 'Contributors', 'ISBN/UID', 'Format', 'Read Status', 'Date Added', 'Last Date Read', 'Dates Read', 'Read Count', 'Moods', 'Pace',
    'Character- or Plot-Driven?', 'Strong Character Development?', 'Loveable Characters?', 'Diverse Characters?', 'Flawed Characters?', 'Star Rating', 'Review',
    'Content Warnings', 'Content Warning Description', 'Tags', 'Owned?'];
  const SG_ST = /^(read|to-read|currently-reading|did-not-finish|paused)$/i;
  const sgRow = r => r && r.length >= 18 && r.length <= 30 && SG_ST.test(String(r[5] || '').trim()) && String(r[0] || '').trim();
  const toCSV = rows => rows.map(r => r.map(f => /[",\n\r]/.test(f) ? '"' + String(f).replace(/"/g, '""') + '"' : f).join(',')).join('\n');
  const titleHead = r => lc(r || []).some(h => /^(book )?title$/.test(h));
  function tsv(text) {
    return String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()).map(l => l.split('\t').map(f => f.replace(/^"([\s\S]*)"$/, '$1').replace(/""/g, '"')));
  }
  function pastedRows(text) {
    const t = String(text || '').replace(/^\uFEFF/, ''), lines = t.split(/\r?\n/).filter(l => l.trim()), first = lines[0] || '';
    const tabby = /\t/.test(first) && lines.filter(l => /\t/.test(l)).length >= lines.length * 0.6;
    let rows = tabby ? tsv(t) : /,/.test(first) ? parseCSV(t) : [];
    rows = rows.filter(r => r.some(f => String(f).trim()));
    if (rows.length && detect(rows) !== 'goodreads' && rows.filter(grRow).length >= Math.max(1, rows.length * 0.6)) rows = [GR_HEAD].concat(rows.filter(grRow));
    else if (rows.length && detect(rows) !== 'storygraph' && rows.filter(sgRow).length >= Math.max(1, rows.length * 0.6)) rows = [SG_HEAD].concat(rows.filter(sgRow));   // ink test 61
    return { rows, tabby };
  }
  function importText(text, hint) {
    if (hint === 'list') {
      // v38: a whole export pasted into the list box (an iPhone shows the Goodreads file as text) reads as the export, with ratings and dates.
      // ink test 59: also tab-separated (copied from a file preview or a spreadsheet) and rows missing their heading row
      const { rows: pr, tabby } = pastedRows(text);
      // ink test 61: a pasted Libby Timeline (comma or tab copy)
      const lv = libbyEvents(tabby ? toCSV(pr) : text); if (lv) return { kind: 'libby', name: NAMES.libby, books: fromLibby(lv) };
      if (pr.length >= 2) { const k = detect(pr);
        if (k === 'goodreads' || k === 'storygraph') return { kind: k, name: NAMES[k], books: (k === 'goodreads' ? fromGoodreads(pr) : fromStoryGraph(pr)).filter(b => b.t) };
        if ((tabby && lc(pr[0]).some(h => /title/.test(h))) || titleHead(pr[0])) return { kind: 'generic', name: NAMES.generic, books: fromGeneric(pr).filter(b => b.t) }; }
      return { kind: 'list', name: 'your list', books: fromList(text).filter(b => b.t) };
    }
    const lev = libbyEvents(text);
    if (lev) return { kind: 'libby', name: NAMES.libby, books: fromLibby(lev) };
    if (/^\s*[\[{]/.test(String(text || ''))) return { kind: 'list', name: 'that file', books: [] };
    let rows = parseCSV(text);
    if (rows.length >= 1 && detect(rows) !== 'goodreads' && rows.filter(grRow).length >= Math.max(1, rows.length * 0.6)) rows = [GR_HEAD].concat(rows.filter(grRow));   // ink test 59
    else if (rows.length >= 1 && detect(rows) !== 'storygraph' && rows.filter(sgRow).length >= Math.max(1, rows.length * 0.6)) rows = [SG_HEAD].concat(rows.filter(sgRow));   // ink test 61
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

  /* ink test 59: books that came in from such a paste. Gives [[book, fix]], fix = the details worked out again.
     (a) a whole Goodreads row in the title ("54493401,Project Hail Mary,Andy Weir,..." or with tabs): read it again as the export;
     (b) list numbers ("1 Dune") on at least 3 books that count up, mostly. */
  function fixTitles(books) {
    const out = [], seen = new Set();
    books.forEach(b => {
      const t = String(b.t || ''), a = String(b.a || '');
      if (!/^\s*\d{3,12}\s*[,\t]/.test(t)) return;
      let fix = null;
      if (/\t/.test(t)) { const p = t.split('\t').map(x => x.trim()); if (p.length >= 3 && /^\d+$/.test(p[0]) && p[1]) fix = { ...splitSeries(p[1]), a: p[2] || '' }; }
      else {
        const tries = [',', ' by ', ' - ', ' – ', ' — '].map(j => parseCSV(t + j + a)[0] || []).filter(grRow);
        const r = tries.find(x => x.length === GR_HEAD.length) || tries[0];
        if (r) { const g = fromGoodreads([GR_HEAD, r])[0]; if (g && g.t) fix = g; }
        else { const r2 = parseCSV(t)[0] || []; if (r2.length >= 4 && r2[1] && !/^\s*\d/.test(r2[1])) fix = { ...splitSeries(String(r2[1]).trim()), a: String(r2[2] || '').trim() }; }
      }
      if (fix && fix.t) { out.push([b, { ...fix, full: !!fix.src } ]); seen.add(b); }
    });
    // ink test 61: StoryGraph lines (title first, so no number in front, but the whole line is in the title)
    books.forEach(b => {
      if (seen.has(b)) return; const t = String(b.t || ''), a = String(b.a || '');
      let r = null;
      if (/\t/.test(t)) { const p = t.split('\t'); if (p.length >= 6 && SG_ST.test(String(p[5]).trim())) { r = p.slice(0, SG_HEAD.length); while (r.length < SG_HEAD.length) r.push(''); } }
      else if ((t.match(/,/g) || []).length >= 8) r = [',', ' by ', ' - ', ' – ', ' — '].map(j => parseCSV(t + j + a)[0] || []).filter(sgRow).sort((x, y) => Math.abs(x.length - SG_HEAD.length) - Math.abs(y.length - SG_HEAD.length))[0] || null;
      if (!r) return; const g = fromStoryGraph([SG_HEAD, r])[0];
      if (g && g.t) { out.push([b, { ...g, full: true }]); seen.add(b); }
    });
    // ink test 61: a pasted file whose heading row became a "book" ("Title,Author,Rating" or "cover,title,author,…"): read the lines under it again
    const hb = books.find(b => !seen.has(b) && /,/.test(String(b.t || '')) && titleHead(parseCSV(String(b.t) + ',' + String(b.a || ''))[0]) || (!seen.has(b) && /^cover,title,author/i.test(String(b.t || ''))));
    if (hb) {
      const head = parseCSV(String(hb.t) + ',' + String(hb.a || ''))[0], hl = toCSV([head]);
      books.forEach(b => {
        if (b === hb || seen.has(b) || (b.row && hb.row && b.row < hb.row)) return;
        const t = String(b.t || ''), a = String(b.a || ''); if (!/,/.test(t)) return;
        const line = [',', ' by ', ' - ', ' – ', ' — '].map(j => t + j + a).sort((x, y) => Math.abs((parseCSV(x)[0] || []).length - head.length) - Math.abs((parseCSV(y)[0] || []).length - head.length))[0];
        const r = importText(hl + '\n' + line);
        if (r.books.length === 1 && r.books[0].t && r.books[0].t !== t) { out.push([b, { ...r.books[0], full: true, src: r.name }]); seen.add(b); }
      });
      if (seen.size) out.unshift([hb, { del: true, t: '' }]);
    }
    const rest = b => String(b.t).replace(NUMRE, '').trim();
    const nb = books.filter(b => !seen.has(b) && NUMRE.test(String(b.t || '')) && rest(b) && !/^\d/.test(rest(b)))
      .sort((x, y) => (x.row || 0) - (y.row || 0));
    // runs: books next to each other (in sheet order) whose numbers go up by one. Only runs of 3 or more count.
    const ns = nb.map(b => +String(b.t).match(NUMRE)[1]), inRun = new Map();
    for (let i = 0; i < nb.length; ) {
      let j = i; while (j + 1 < nb.length && ns[j + 1] === ns[j] + 1 && (!nb[j].row || !nb[j + 1].row || nb[j + 1].row - nb[j].row <= 3)) j++;
      if (j - i + 1 >= 3) for (let k = i; k <= j; k++) inRun.set(nb[k], j - i + 1);
      i = j + 1;
    }
    nb.forEach(b => { if (!inRun.has(b)) return;
      const weak = inRun.get(b) < 5 && !/^\s*(?:#|no\.?\s*)?\d{1,4}\s*[.):\-–—]/i.test(String(b.t));   // "13 Hours": just a space after the number, short run
      const sp = splitSeries(rest(b)); out.push([b, { ...(b.s ? { t: sp.t } : sp), weak, old: String(b.t) }]); });
    return out;
  }
  const api = { fixTitles, GR_HEAD, SG_HEAD, parseCSV, splitSeries, isoDate, importText, dedupe, summary, fromList, fromLibby, libbyEvents, libbyFile, hashOf };
  if (typeof module !== 'undefined') module.exports = api; else root.ShelfImport = api;
})(this);
