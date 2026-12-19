/* Shelf Life data: Google sign-in and the reader's own "Shelf Life" spreadsheet in their Drive.
   Only the drive.file permission is used, so Shelf Life can see the files it creates and nothing else.
   Visitors (and the owner, for viewing) read the shelf through the sheet's public "anyone with the
   link can view" setting, so looking at a shelf never needs a sign-in. */
(function (root) {
  'use strict';
  const CLIENT_ID = '165991326842-tmsru09mi79i7s0vf18mfur9vmrteoj2.apps.googleusercontent.com';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets', DRIVE = 'https://www.googleapis.com/drive/v3/files';
  const BOOK_COLS = ['Date read', 'Title', 'Author', 'Series', '#', 'Rating (0-10 or DNF)', 'Status', 'Review', 'Pages', 'Published',
    'Favorite', 'ISBN', 'Cover', 'Open Library', 'Added', 'Subjects', 'Set in', 'Description', 'First line', 'Cover image'];
  const SETTING_ROWS = [['Your name', 'name'], ['Site title', 'title'], ['Theme', 'look'], ['Title font', 'font'], ['Rating style', 'rating'], ['Google account', 'email'], ['Libby library', 'libby'], ['Book clubs', 'clubs'], ['Club picks', 'clubfit'], ['Favorite genres', 'favg'], ['Hidden genres', 'hideg'], ['Backups', 'backup'], ['Last backup', 'lastbk'], ['Body font', 'bfont'], ['Badges', 'medals'], ['Pinned badges', 'pins'], ['Last import', 'lastimp'], ['Shelves', 'shelves'], ['Reading goal', 'goal'], ['Recs tastes', 'tastes'], ['Formats I own', 'fmts']];
  let token = null, tokenExp = 0, tokenClient = null, gisReady = null, email = '';
  try { email = JSON.parse(localStorage.getItem('sl_email') || '""'); } catch (e) {}
  /* Remember sign-in across reloads: Google's access token lasts about an hour, so keep it (and when it runs out)
     on this device until then. On Android, Google's sign-in tab can drop you on another tab, and coming back
     shouldn't mean signing in again. */
  const TOK = 'sl_tok';
  function keepToken() { try { localStorage.setItem(TOK, JSON.stringify({ t: token, exp: tokenExp })); } catch (e) {} }
  function forgetToken() { token = null; tokenExp = 0; try { localStorage.removeItem(TOK); } catch (e) {} }
  try { const k = JSON.parse(localStorage.getItem(TOK) || 'null');
    if (k && k.t && k.exp > Date.now()) { token = k.t; tokenExp = k.exp; } else if (k) localStorage.removeItem(TOK); } catch (e) {}

  function loadGIS() {
    if (gisReady) return gisReady;
    gisReady = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => res(); s.onerror = () => { gisReady = null; rej(new Error('Couldn’t reach Google. Check your connection and try again.')); };
      document.head.appendChild(s);
    });
    return gisReady;
  }
  /* Must be called from a tap or click, or the browser blocks Google's sign-in window */
  function signIn(hint) {
    return loadGIS().then(() => new Promise((res, rej) => {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID, scope: SCOPE, login_hint: hint || email || undefined,
        callback: r => {
          if (r.error) return rej(new Error(r.error === 'access_denied' ? 'Sign-in was cancelled.' : 'Google sign-in didn’t work (' + r.error + ').'));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return rej(new Error('Shelf Life needs the Google Drive permission to make your spreadsheet. Please tick the box and try again.'));
          token = r.access_token; tokenExp = Date.now() + (r.expires_in - 60) * 1000; keepToken();
          fetch(DRIVE.replace('/files', '/about') + '?fields=user(emailAddress)', { headers: { Authorization: 'Bearer ' + token } })
            .then(x => x.ok ? x.json() : null).then(j => { const e = j && j.user && j.user.emailAddress; if (e) { email = e; try { localStorage.setItem('sl_email', JSON.stringify(e)); } catch (er) {} } })
            .catch(() => {}).finally(() => { res(token); try { root.dispatchEvent(new Event('sl-signin')); } catch (er) {} });
        },
        error_callback: e => rej(new Error(e && e.type === 'popup_closed' ? 'The Google window was closed before signing in.' : 'Google sign-in was blocked. If your browser blocks pop-ups, allow them for this site.'))
      });
      tokenClient.requestAccessToken({ prompt: '' });
    }));
  }
  const signedIn = () => { if (token && Date.now() >= tokenExp) forgetToken(); return !!token; };
  /* Sign out on this device (forgets the saved sign-in) */
  function signOut() {
    const t = token; forgetToken();
    try { if (t && root.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(t, () => {}); } catch (e) {}
  }
  async function api(url, opt) {
    if (!signedIn()) throw new Error('Please sign in again.');
    opt = opt || {};
    const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
    if (r.status === 401) { forgetToken(); throw new Error('Your Google sign-in ran out. Please try again.'); }
    if (!r.ok) {
      let m = ''; try { m = (await r.json()).error.message; } catch (e) {}
      const er = new Error('Google said: ' + (m || r.status));
      if (/quota|storage/i.test(m) && !/rate|per minute|per user/i.test(m)) er.full = true;   // Drive is full (not a speed limit)
      throw er;
    }
    return r.status === 204 ? null : r.json();
  }

  const rowOf = b => [b.d || '', b.t, b.a || '', b.s || '', b.n || '', b.st === 'DNF' ? 'DNF' : (b.r ?? ''), b.st || 'Read', b.v || '',
    b.p || '', b.y || '', b.f ? 'Yes' : '', b.isbn || '', b.c || '', b.k || '', b.added || '',
    (b.subj || []).join(' | '), (b.pl || []).join(' | '), b.desc || '', b.fs || '', b.img || ''];
  function bookOf(r, i, df) {
    const g = k => (r[k] == null ? '' : String(r[k]).trim());
    const rating = g(5), st = g(6) || 'Read';
    const b = { row: i + 2, d: normDate(g(0), df === true), t: g(1), a: g(2), st: /^dnf$/i.test(rating) ? 'DNF' : st };
    if (g(3)) b.s = g(3); if (g(4)) b.n = g(4);
    const n = parseFloat(rating); if (b.st === 'DNF') b.r = 0; else if (isFinite(n)) b.r = n;
    if (g(7)) b.v = g(7); if (parseFloat(g(8))) b.p = parseInt(g(8)); if (parseFloat(g(9))) b.y = parseInt(g(9));
    if (/^(y|yes|true|1|x|★)/i.test(g(10))) b.f = 1; if (g(11)) b.isbn = g(11).replace(/[^0-9X]/gi, '');
    if (g(12)) b.c = parseInt(g(12)) || 0; if (g(13)) b.k = g(13); if (g(14)) b.added = normDate(g(14), df === true);
    if (g(15)) b.subj = g(15).split(' | ').filter(Boolean); if (g(16)) b.pl = g(16).split(' | ').filter(Boolean);
    if (g(17)) b.desc = g(17); if (g(18)) b.fs = g(18); if (/^https:\/\//.test(g(19))) b.img = g(19);
    return b;
  }
  /* AQ (review M5): never a month over 12. 15/03/2023 is day-first; df = the sheet's dates are day-first (one of them has a day over 12) */
  const okYMD = (y, mo, d) => +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31 ? y + '-' + String(+mo).padStart(2, '0') + '-' + String(+d).padStart(2, '0') : '';
  const dayFirst = rows => rows.some(r => [0, 14].some(k => { const m = String((r || [])[k] || '').trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-]\d{4}/); return m && +m[1] > 12 && +m[2] <= 12; }));
  function normDate(v, df) {
    if (!v) return '';
    let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return okYMD(m[1], m[2], m[3]) || okYMD(m[1], m[3], m[2]) || m[1];
    if (/^\d{4}(\.0+)?$/.test(v)) return v.slice(0, 4); // just the year (e.g. 2019)
    m = v.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/);
    if (m) return (df || +m[1] > 12 ? okYMD(m[3], m[2], m[1]) || okYMD(m[3], m[1], m[2]) : okYMD(m[3], m[1], m[2]) || okYMD(m[3], m[2], m[1])) || m[3];
    const d = new Date(v); return isNaN(d) ? '' : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* Make the reader's spreadsheet, fill it, and open it for viewing by link */
  async function createShelf(site, books, step) {
    step = step || (() => {});
    step('Making your spreadsheet');
    const ss = await api(SHEETS, { method: 'POST', body: JSON.stringify({
      properties: { title: (site.title || 'Shelf Life') + (site.name ? ' (' + site.name + ')' : '') },
      sheets: [{ properties: { sheetId: 0, title: 'Books', gridProperties: { frozenRowCount: 1, rowCount: Math.max(1000, books.length + 200), columnCount: BOOK_COLS.length + 2 } } },
               { properties: { sheetId: 1, title: 'Settings', gridProperties: { frozenRowCount: 1, rowCount: 50, columnCount: 3 } } }]
    }) });
    const id = ss.spreadsheetId, booksId = ss.sheets[0].properties.sheetId, setId = ss.sheets[1].properties.sheetId;
    step('Adding your books');
    /* v26: imported reviews start private: they go to the private notes sheet (row N = Books row N), not the Review column */
    const rv = books.map((b, i) => ({ row: i + 2, b, text: String(b.v || '').trim().slice(0, 49000) })).filter(x => x.text);
    const data = [{ range: 'Books!A1', values: [BOOK_COLS].concat(books.map(b => rowOf({ ...b, v: '' }))) },
                  { range: 'Settings!A1', values: [['Setting', 'Value', 'What it’s for']].concat(settingsRows(site)) }];
    await api(SHEETS + '/' + id + '/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
    if (rv.length) {
      step('Putting your reviews in your private notes');
      const d = new Date(), when = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      await saveNotes(await makeNotes(id, site.title || 'Shelf Life'), rv, when);
    }
    step('Tidying it up');
    await api(SHEETS + '/' + id + ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [
      { repeatCell: { range: { sheetId: booksId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: .85, green: .66, blue: .31 } } }, fields: 'userEnteredFormat(textFormat,backgroundColor)' } },
      { repeatCell: { range: { sheetId: setId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat' } },
      { updateDimensionProperties: { range: { sheetId: booksId, dimension: 'COLUMNS', startIndex: 1, endIndex: 3 }, properties: { pixelSize: 240 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: booksId, dimension: 'COLUMNS', startIndex: 7, endIndex: 8 }, properties: { pixelSize: 320 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: setId, dimension: 'COLUMNS', startIndex: 0, endIndex: 3 }, properties: { pixelSize: 200 }, fields: 'pixelSize' } }
    ] }) });
    step('Opening it to people with your link');
    await api(DRIVE + '/' + id + '?fields=id', { method: 'PATCH', body: JSON.stringify({ appProperties: { shelflife: 'shelf' }, description: 'Your Shelf Life books. Edit freely; your site reads this sheet.' }) });
    await api(DRIVE + '/' + id + '/permissions', { method: 'POST', body: JSON.stringify({ role: 'reader', type: 'anyone' }) });
    return id;
  }
  const HELP = { fmts: 'Formats you buy, asked when you mark a book as owned (hardcover,paperback,ebook,audiobook). Blank or all = all four. Picked in Settings on your site.', name: 'Shown on your site ("read by …").', title: 'The big title at the top of your site.', look: 'Library, Leather, Ink, Paperback, Reading room or Bright.',
    font: 'Marquee, Art Deco, Elegant, Typewriter, Engraved, Poster, Space age or Bookplate.', bfont: 'The everyday text: clean (Inter), bookish (Literata) or easy (Atkinson Hyperlegible). Blank = clean.', rating: '10 stars, 5 stars, Number or Thumbs. Your sheet always keeps 0 to 10.',
    libby: 'Your library in Libby, picked in Settings on your site.', clubs: 'Book clubs whose picks show on Recs (blank = all, none = off). Picked in Settings on your site.',
    clubfit: 'fit = only picks that fit your shelf, all = every pick.', favg: 'Genres that come first on Recs (ids like fantasy,mystery). Picked in Settings on your site.', hideg: 'Genres never shown on Recs (ids like romance). Picked in Settings on your site.', backup: 'How often your site copies this sheet and your private notes to a “Shelf Life backups” folder: off, daily, weekly or monthly (blank = weekly).', email: 'Not used anymore: left blank so your email address isn’t in this shared sheet.', lastbk: 'When your site last backed up this sheet, so every phone and computer knows (filled in by the site).', medals: 'Badges & achievements: on or off (blank = on). Switched in Games on your site.', pins: 'Which badges show under your title plate (filled in by the site; blank = your newest).', shelves: 'Your shelves (saved searches). Made and changed in Settings on your site; leave it as it is.', tastes: 'Genres switched on or off for Recs “Picked for your tastes” (filled in by the site; leave it as it is).', goal: 'Books you want to finish each year, like 2027:24 (year:books). Set on your site in Stats or Settings.', lastimp: 'Your last import, so the site can offer to undo it for a day (filled in by the site; leave it as it is).' };
  function settingsRows(site) {
    site = { ...site, email: '' };   // ink test 58: the owner's email is no longer kept in the (link-shared) sheet
    return SETTING_ROWS.map(([label, k]) => [label, site[k] || '', HELP[k]]);
  }
  /* A shelf this Google account already made (for a new phone or computer) */
  async function findShelf() {
    const q = encodeURIComponent("appProperties has { key='shelflife' and value='shelf' } and trashed=false");
    const r = await api(DRIVE + '?q=' + q + '&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=5');
    return (r.files || [])[0] || null;
  }

  /* Read a shelf without signing in: the sheet's plain CSV export (Books is tab 0, Settings is tab 1).
     Works for anyone once the sheet is shared as "anyone with the link can view". */
  async function csvTab(id, gid) {
    const u = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(id) + '/export?format=csv&gid=' + gid + '&t=' + Date.now();
    let r;
    try { r = await fetch(u); }
    catch (e) {
      // ink test 65: a Restricted sheet sends the browser to Google's sign-in page, which the browser blocks, so fetch fails.
      // If Google itself answers (a no-cors request gets through), the sheet just isn't shared; otherwise it's a real network problem.
      let up = false; try { await fetch('https://docs.google.com/favicon.ico?t=' + Date.now(), { mode: 'no-cors' }); up = true; } catch (e2) {}
      if (up) throw new Error('This shelf isn’t shared, or the link is wrong.');
      throw e;
    }
    const type = r.headers.get('content-type') || '';
    if (!r.ok || !/csv/.test(type)) throw new Error('This shelf isn’t shared, or the link is wrong.');
    return root.ShelfImport.parseCSV(await r.text(), true);   // v20: blank rows kept, so row numbers match the sheet
  }
  async function apiTabs(id) {
    const get = rg => api(SHEETS + '/' + encodeURIComponent(id) + '/values:batchGet?ranges=' + rg.map(encodeURIComponent).join('&ranges='))
      .then(r => (r.valueRanges || []).map(v => (v.values || []).map(x => x.map(c => String(c == null ? '' : c)))));
    const [two, sk] = await Promise.all([get(['Books!A1:T', 'Settings!A1:C']), get(['Skipped!A1:E']).catch(() => [[]])]);   // older shelves have no Skipped tab
    return [two[0], two[1] || [], sk[0] || []];
  }
  let PRIV = {};
  async function loadShelf(id) {
    let bt, st, kt;
    try { [bt, st, kt] = await Promise.all([csvTab(id, 0), csvTab(id, 1).catch(() => []), csvTab(id, SKIP_GID).catch(() => [])]); PRIV[id] = false; }
    catch (e) {
      if (!/isn’t shared/.test(e.message)) throw e;
      // AQ: a shelf that isn't shared opens for its owner while signed in (this account made it, so drive.file can read it)
      if (!signedIn()) { const er = new Error('This shelf is private, or the link is wrong.'); er.priv = true; throw er; }
      try { [bt, st, kt] = await apiTabs(id); } catch (e2) { const er = new Error('This shelf is private, or the link is wrong.'); er.priv = true; throw er; }
      if (!bt || !bt.length) throw new Error('This shelf is private, or the link is wrong.');
      PRIV[id] = true;
    }
    const DF = dayFirst(bt.slice(1));
    const books = bt.slice(1).map((r, i) => bookOf(r, i, DF)).filter(b => b.t);
    known[id] = {}; books.forEach(b => { known[id][b.row] = b.t; });
    cells[id] = {}; bt.forEach((r, i) => { if (i && String(r[1] || '').trim()) cells[id][i + 1] = r.map(v => String(v == null ? '' : v)); });
    let check = null; try { check = fpCheck(id); } catch (e) {}
    const site = {};
    st.slice(1).forEach(r => { const k = String(r[0] || '').trim().toLowerCase(), v = String(r[1] || '').trim();
      const m = SETTING_ROWS.find(x => x[0].toLowerCase() === k); if (m && v) site[m[1]] = v; });
    site.skips = skipsOf(kt || []); site.check = check; if (PRIV[id]) site.priv = 1;   // v22: what changed since the owner's last visit (null for visitors)
    return { books, site };
  }
  /* v20 safety check: before anything is written to or cleared from a Books row, make sure that row still holds the title this
     page thinks it does. If the sheet changed (or the page counted rows wrong), nothing is saved. */
  const known = {};
  const cellRow = c => { const m = String(c).match(/^([A-Z]+)(\d+)/); return m ? [m[1], +m[2]] : ['', 0]; };
  async function checkRows(id, rows) {
    const K = known[id];
    if (!K) throw new Error('This page is showing a saved copy of your shelf. Reload it with a connection, then try again. Nothing was saved.');
    rows = [...new Set(rows)].filter(r => r > 1); if (!rows.length) return;
    const got = (await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Books!B1:B' + Math.max(...rows)))).values || [];
    const t = r => String((got[r - 1] || [])[0] || '').trim(), bad = rows.find(r => t(r) !== String(K[r] || '').trim());
    if (bad) throw new Error('Your spreadsheet changed since this page opened (row ' + bad + ' isn’t “' + K[bad] + '” any more). Nothing was saved. Reload the page and try again.');
  }
  /* Save looked-up covers back into the sheet (owner only, when signed in) */
  async function saveCells(id, updates) {
    if (!signedIn() || !updates.length) return;
    await checkRows(id, updates.map(u => cellRow(u.cell)[1]));
    await api(SHEETS + '/' + id + '/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW',
      data: updates.map(u => ({ range: 'Books!' + u.cell, values: [u.values] })) }) });
    if (known[id]) updates.forEach(u => { const [c, r] = cellRow(u.cell); if (c === 'A' && u.values.length > 1) known[id][r] = u.values[1]; else if (c === 'B') known[id][r] = u.values[0]; });
    if (cells[id]) { updates.forEach(u => { const [c, r] = cellRow(u.cell); let col = 0; for (const ch of c) col = col * 26 + ch.charCodeAt(0) - 64;
      const row = cells[id][r] || (cells[id][r] = []); u.values.forEach((v, j) => { row[col - 1 + j] = v == null ? '' : String(v); }); }); fpSave(id); }
  }
  const sheetUrl = (id, who) => 'https://docs.google.com/spreadsheets/d/' + id + '/edit' + ((who || email) ? '?authuser=' + encodeURIComponent(who || email) : '');
  /* Older shelves have fewer columns: add the new headings once */
  const upgraded = {};
  async function upgradeSheet(id) {
    if (!signedIn() || upgraded[id]) return;
    // widen the Books tab if it was made before the newer columns existed
    const meta = await api(SHEETS + '/' + id + '?fields=sheets(properties(sheetId,title,gridProperties))');
    const tab = (meta.sheets || []).find(x => x.properties.title === 'Books') || meta.sheets[0];
    const need = BOOK_COLS.length - ((tab.properties.gridProperties || {}).columnCount || 0);
    if (need > 0) await api(SHEETS + '/' + id + ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [
      { appendDimension: { sheetId: tab.properties.sheetId, dimension: 'COLUMNS', length: need } }] }) });
    await api(SHEETS + '/' + id + '/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: [
      { range: 'Books!A1', values: [BOOK_COLS] }
    ] }) });
    upgraded[id] = true;
  }
  /* Add books at the end of the Books tab (after the last row with anything in it). Returns the first row number. */
  async function addBooks(id, books) {
    if (!books.length) return 0;
    await upgradeSheet(id);
    const meta = await api(SHEETS + '/' + id + '?fields=sheets(properties(sheetId,title,gridProperties))');
    const tab = (meta.sheets || []).find(x => x.properties.title === 'Books') || meta.sheets[0];
    const used = await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Books!A:C'));
    const start = Math.max(2, (used.values || []).length + 1), end = start + books.length - 1;
    const rows = (tab.properties.gridProperties || {}).rowCount || 0;
    if (end > rows) await api(SHEETS + '/' + id + ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [
      { appendDimension: { sheetId: tab.properties.sheetId, dimension: 'ROWS', length: end - rows + 100 } }] }) });
    await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Books!A' + start + ':T' + end) + '?valueInputOption=RAW', { method: 'PUT',
      body: JSON.stringify({ values: books.map(rowOf) }) });
    if (known[id]) books.forEach((b, i) => { known[id][start + i] = b.t; });
    if (cells[id]) { books.forEach((b, i) => { cells[id][start + i] = rowOf(b).map(v => v == null ? '' : String(v)); }); fpSave(id); }
    return start;
  }
  /* Empty one book's row (rows below don't move, so every other book keeps its row number) */
  async function clearRow(id, row) {
    await checkRows(id, [row]);
    await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Books!A' + row + ':T' + row) + ':clear', { method: 'POST', body: '{}' });
    if (known[id]) known[id][row] = '';
    if (cells[id]) { delete cells[id][row]; fpSave(id); }
  }
  /* Empty several rows in one go (Find duplicates) */
  async function clearRows(id, rows) {
    if (!rows.length) return;
    await checkRows(id, rows);
    await api(SHEETS + '/' + id + '/values:batchClear', { method: 'POST', body: JSON.stringify({ ranges: rows.map(r => 'Books!A' + r + ':T' + r) }) });
    if (known[id]) rows.forEach(r => { known[id][r] = ''; });
    if (cells[id]) { rows.forEach(r => { delete cells[id][r]; }); fpSave(id); }
  }
  /* Suggestions the owner skipped live in a "Skipped" tab (sheet id 2, made the first time). Older versions ignore it. */
  const SKIP_GID = 2, SKIP_COLS = ['Title', 'Author', 'Skip until', 'Skipped on', 'Open Library'];
  function skipsOf(rows) {
    if (!rows.length || String(rows[0][0]).trim() !== 'Title' || String(rows[0][2]).trim() !== 'Skip until') return [];   // no Skipped tab yet
    return rows.map((r, i) => ({ t: String(r[0] || '').trim(), a: String(r[1] || '').trim(), until: String(r[2] || '').trim() || 'Forever', on: String(r[3] || '').trim(), k: String(r[4] || '').trim(), row: i + 1 }))
      .slice(1).filter(x => x.t);
  }
  async function addSkip(id, sk) {
    const meta = await api(SHEETS + '/' + id + '?fields=sheets(properties(sheetId,title))');
    if (!(meta.sheets || []).some(x => x.properties.sheetId === SKIP_GID)) {
      await api(SHEETS + '/' + id + ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [
        { addSheet: { properties: { sheetId: SKIP_GID, title: 'Skipped', gridProperties: { frozenRowCount: 1 } } } }] }) });
      await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Skipped!A1:E1') + '?valueInputOption=RAW', { method: 'PUT', body: JSON.stringify({ values: [SKIP_COLS] }) });
    }
    const used = await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Skipped!A:A'));
    const row = Math.max(2, (used.values || []).length + 1);
    await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Skipped!A' + row + ':E' + row) + '?valueInputOption=RAW', { method: 'PUT',
      body: JSON.stringify({ values: [[sk.t, sk.a || '', sk.until, sk.on, sk.k || '']] }) });
    return row;
  }
  async function removeSkip(id, row) {
    await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Skipped!A' + row + ':E' + row) + ':clear', { method: 'POST', body: '{}' });
  }
  /* Save one setting. v29: found by its label in column A; a setting the sheet doesn't have yet (Body font on older
     shelves) goes in its usual row (SETTING_ROWS order, so Body font is row 15) if that's empty, otherwise after the last row. */
  async function setSetting(id, k, val) {
    const i = SETTING_ROWS.findIndex(x => x[1] === k); if (i < 0) throw new Error('Unknown setting');
    const col = ((await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Settings!A1:A100'))).values || []).map(r => String((r || [])[0] || '').trim().toLowerCase());
    const label = SETTING_ROWS[i][0].toLowerCase();
    let row = col.indexOf(label) + 1;
    if (!row) row = !col[i + 1] ? i + 2 : col.length + 1;
    await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Settings!A' + row + ':C' + row) + '?valueInputOption=RAW', { method: 'PUT',
      body: JSON.stringify({ values: [[SETTING_ROWS[i][0], val, HELP[k] || '']] }) });
  }
  /* Private notes (v15): a second spreadsheet in the owner's Drive that is never shared, so only they can read it.
     Row N of the Notes tab belongs to the book in row N of the Books tab (book rows never move). */
  const NOTE_COLS = ['Book row', 'Title', 'Author', 'Private note', 'Updated'], noteRows = {};
  async function findNotes(shelfId) {
    const q = encodeURIComponent("appProperties has { key='shelflife' and value='notes' } and appProperties has { key='shelf' and value='" + String(shelfId).replace(/'/g, '') + "' } and trashed=false");
    const r = await api(DRIVE + '?q=' + q + '&fields=files(id)&pageSize=1');
    return ((r.files || [])[0] || {}).id || '';
  }
  async function makeNotes(shelfId, title) {
    const ss = await api(SHEETS, { method: 'POST', body: JSON.stringify({
      properties: { title: 'Private notes' + (title ? ' for ' + title : '') + ' (Shelf Life)' },
      sheets: [{ properties: { sheetId: 0, title: 'Notes', gridProperties: { frozenRowCount: 1, rowCount: 2000, columnCount: NOTE_COLS.length } } }] }) });
    const id = ss.spreadsheetId; noteRows[id] = 2000;
    await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Notes!A1:E1') + '?valueInputOption=RAW', { method: 'PUT', body: JSON.stringify({ values: [NOTE_COLS] }) });
    await api(DRIVE + '/' + id + '?fields=id', { method: 'PATCH', body: JSON.stringify({ appProperties: { shelflife: 'notes', shelf: shelfId },
      description: 'Private notes for your Shelf Life. This file is not shared: only you can see it.' }) });
    return id;
  }
  /* { bookRow: { t, a, v } } */
  async function loadNotes(id) {
    const r = await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Notes!A1:E'));
    const out = {};
    (r.values || []).forEach((x, i) => { if (i && x[3] && String(x[3]).trim()) out[i + 1] = { t: String(x[1] || ''), a: String(x[2] || ''), v: String(x[3]), u: String(x[4] || '') }; });
    return out;
  }
  /* AQ (review H2): notes sit in the row of their book. Before a row of the Notes tab is written or emptied, read it again: if it holds
     another book's note (the Books tab was sorted, or a row was deleted or added, since), that note is never overwritten. It moves to
     a "Lost notes" tab (written), or is left alone (emptied). x.was = the title the note was saved under, when a book was renamed. */
  const nKey = t => String(t || '').toLowerCase().replace(/\s*[(\[][^()\[\]]*[)\]]\s*$/, '').replace(/^(the|a|an)\s+/, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
  async function keepLost(id, items, when) {
    if (!items.length) return;
    const m = await api(SHEETS + '/' + id + '?fields=sheets(properties(title))');
    if (!(m.sheets || []).some(x => x.properties.title === 'Lost notes')) {
      await api(SHEETS + '/' + id + ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [{ addSheet: { properties: { title: 'Lost notes', gridProperties: { frozenRowCount: 1, columnCount: 6 } } } }] }) });
      await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Lost notes!A1:F1') + '?valueInputOption=RAW', { method: 'PUT', body: JSON.stringify({ values: [['Title', 'Author', 'Private note', 'Updated', 'Was in row', 'Moved here']] }) });
    }
    await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Lost notes!A1:F1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { method: 'POST',
      body: JSON.stringify({ values: items.map(x => [x.t || '', x.a || '', x.v || '', x.u || '', x.row || '', when || '']) }) });
  }
  async function guardNotes(id, items, when) {
    if (!items.length) return items;
    const lo = Math.min(...items.map(x => x.row)), hi = Math.max(...items.map(x => x.row));
    const r = await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Notes!A' + lo + ':E' + hi));
    const V = r.values || [], lost = [], keep = [];
    items.forEach(x => {
      const c = V[x.row - lo] || [], v = String(c[3] || '').trim();
      const theirs = v && c[1] && nKey(c[1]) !== nKey(x.b.t) && !(x.was && nKey(c[1]) === nKey(x.was));
      if (!theirs) { keep.push(x); return; }
      if (!x.text) return;   // emptying a row that holds another book's note: leave it
      lost.push({ t: String(c[1] || ''), a: String(c[2] || ''), v: String(c[3] || ''), u: String(c[4] || ''), row: x.row }); keep.push(x);
    });
    await keepLost(id, lost, when);
    return keep;
  }
  async function saveNote(id, row, b, text, when, was) {
    if (!noteRows[id]) { const m = await api(SHEETS + '/' + id + '?fields=sheets(properties(gridProperties))'); noteRows[id] = (((m.sheets || [])[0] || {}).properties || {}).gridProperties.rowCount || 0; }
    if (row > noteRows[id]) { await api(SHEETS + '/' + id + ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [
      { appendDimension: { sheetId: 0, dimension: 'ROWS', length: row - noteRows[id] + 500 } }] }) }); noteRows[id] = row + 500; }
    if (!(await guardNotes(id, [{ row, b, text, was }], when)).length) return;
    await api(SHEETS + '/' + id + '/values/' + encodeURIComponent('Notes!A' + row + ':E' + row) + '?valueInputOption=RAW', { method: 'PUT',
      body: JSON.stringify({ values: [text ? [row, b.t || '', b.a || '', text, when || ''] : ['', '', '', '', '']] }) });
  }
  /* v19: several notes in one go (Libby highlights and tags on import). items = [{ row, b, text }] */
  async function saveNotes(id, items, when, force) {
    if (!items.length) return;
    const top = Math.max(...items.map(x => x.row));
    if (!noteRows[id]) { const m = await api(SHEETS + '/' + id + '?fields=sheets(properties(gridProperties))'); noteRows[id] = (((m.sheets || [])[0] || {}).properties || {}).gridProperties.rowCount || 0; }
    if (top > noteRows[id]) { await api(SHEETS + '/' + id + ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests: [
      { appendDimension: { sheetId: 0, dimension: 'ROWS', length: top - noteRows[id] + 500 } }] }) }); noteRows[id] = top + 500; }
    if (!force) { items = await guardNotes(id, items, when); if (!items.length) return; }
    for (let i = 0; i < items.length; i += 300) {
      await api(SHEETS + '/' + id + '/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW',
        data: items.slice(i, i + 300).map(x => ({ range: 'Notes!A' + x.row + ':E' + x.row, values: [x.text ? [x.row, x.b.t || '', x.b.a || '', x.text, when || ''] : ['', '', '', '', '']] })) }) });
    }
  }
  /* v22 health check: a tiny fingerprint (hash) of every book row, kept on this device for the owner's own shelf.
     When the shelf opens, the new fingerprints are compared with the last visit's, so the site can say what changed:
     added, changed, removed, or moved to another row (the sheet was sorted). The site's own saves keep the fingerprints
     up to date, so only changes made elsewhere (or by mistake) show up. */
  const cells = {};
  const FPK = id => 'sl_fp_' + id;
  const isMine = id => { try { return JSON.parse(localStorage.getItem('sl_mine') || '""') === id; } catch (e) { return false; } };
  function hash(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
  function fpOf(id) {
    const m = {}; Object.entries(cells[id] || {}).forEach(([r, c]) => { const v = c.slice(0, BOOK_COLS.length).map(x => String(x).trim());
      while (v.length && !v[v.length - 1]) v.pop(); if (v[1]) m[r] = hash(v.join('\u0001')); });
    return m;
  }
  function fpSave(id) { if (!isMine(id)) return; try { localStorage.setItem(FPK(id), JSON.stringify({ at: Date.now(), rows: fpOf(id) })); } catch (e) {} }
  function fpDiff(prev, now) {
    const pl = {}, restNow = [], restPrev = {};
    Object.entries(prev).forEach(([r, h]) => { if (now[r] !== h) (pl[h] = pl[h] || []).push(r); });
    let moved = 0;
    Object.entries(now).forEach(([r, h]) => { if (prev[r] === h) return; if (pl[h] && pl[h].length) { pl[h].pop(); moved++; } else restNow.push(r); });
    Object.values(pl).forEach(a => a.forEach(r => { restPrev[r] = 1; }));
    let changed = 0, added = 0; restNow.forEach(r => { if (restPrev[r]) { changed++; delete restPrev[r]; } else added++; });
    return { added, changed, removed: Object.keys(restPrev).length, moved, total: Object.keys(now).length, before: Object.keys(prev).length };
  }
  function fpCheck(id) {
    if (!isMine(id)) return null;
    let old = null; try { old = JSON.parse(localStorage.getItem(FPK(id)) || 'null'); } catch (e) {}
    const now = fpOf(id);
    try { localStorage.setItem(FPK(id), JSON.stringify({ at: Date.now(), rows: now })); } catch (e) {}
    return old && old.rows ? { ...fpDiff(old.rows, now), since: old.at || 0 } : { first: true, total: Object.keys(now).length };
  }

  /* v22 backups: copies of the shelf sheet (and the private notes sheet) go to a "Shelf Life backups" folder in the owner's Drive.
     Copies aren't shared with anyone. The newest BK_KEEP sets are kept; older ones are deleted only after a new copy worked.
     If Drive is full, Google refuses the copy (err.full) and the old backups stay as they are. */
  const BK_KEEP = 4;
  const sid = id => String(id).replace(/[^\w-]/g, '');
  async function backupList(shelfId) {
    const q = encodeURIComponent("appProperties has { key='shelflife' and value='backup' } and appProperties has { key='shelf' and value='" + sid(shelfId) + "' } and trashed=false");
    const r = await api(DRIVE + '?q=' + q + '&fields=files(id,name,createdTime,appProperties,parents)&orderBy=createdTime desc&pageSize=100');
    const sets = {}; let folder = '';
    (r.files || []).forEach(f => { const p = f.appProperties || {}, k = p.set || String(f.createdTime).slice(0, 16), at = Date.parse(f.createdTime) || 0;
      const s = sets[k] || (sets[k] = { set: k, at: 0, files: [] }); s.at = Math.max(s.at, at); s.files.push({ id: f.id, kind: p.kind || '', name: f.name });
      if (!folder && f.parents && f.parents[0]) folder = f.parents[0]; });
    if (!folder) folder = await backupFolder(shelfId, false);
    return { folder, sets: Object.values(sets).sort((a, b) => b.at - a.at) };
  }
  async function backupFolder(shelfId, make) {
    const q = encodeURIComponent("appProperties has { key='shelflife' and value='backups' } and appProperties has { key='shelf' and value='" + sid(shelfId) + "' } and mimeType='application/vnd.google-apps.folder' and trashed=false");
    const r = await api(DRIVE + '?q=' + q + '&fields=files(id)&pageSize=1');
    const got = ((r.files || [])[0] || {}).id || '';
    if (got || !make) return got;
    const f = await api(DRIVE + '?fields=id', { method: 'POST', body: JSON.stringify({ name: 'Shelf Life backups', mimeType: 'application/vnd.google-apps.folder',
      appProperties: { shelflife: 'backups', shelf: sid(shelfId) }, description: 'Backup copies of your Shelf Life spreadsheet and private notes. Made by your Shelf Life site; the newest ' + BK_KEEP + ' are kept.' }) });
    return f.id;
  }
  /* minAge (ms): if a backup newer than this already exists (maybe made on another device), don't make another. Returns { at, folder, made } */
  async function backupNow(shelfId, notesId, title, minAge) {
    let L = await backupList(shelfId);
    if (minAge && L.sets[0] && Date.now() - L.sets[0].at < minAge) return { at: L.sets[0].at, folder: L.folder, made: false, count: L.sets.length };
    const folder = L.folder || await backupFolder(shelfId, true);
    const d = new Date(), day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const set = day + 'T' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '-' + d.getTime().toString(36);
    const copy = (id, kind, name) => api(DRIVE + '/' + encodeURIComponent(id) + '/copy?fields=id,createdTime', { method: 'POST', body: JSON.stringify({ name, parents: [folder],
      appProperties: { shelflife: 'backup', shelf: sid(shelfId), kind, set }, description: 'A backup made by Shelf Life on ' + day + '. Not shared. Your site doesn’t read this copy.' }) });
    await copy(shelfId, 'shelf', (title || 'Shelf Life') + ' backup ' + day);
    if (notesId) await copy(notesId, 'notes', 'Private notes backup ' + day);
    L = await backupList(shelfId);
    for (const old of L.sets.slice(BK_KEEP)) for (const f of old.files) { try { await api(DRIVE + '/' + encodeURIComponent(f.id), { method: 'DELETE' }); } catch (e) {} }
    return { at: (L.sets[0] || {}).at || Date.now(), folder: L.folder || folder, made: true, count: Math.min(L.sets.length, BK_KEEP) };
  }
  const folderUrl = (id, who) => 'https://drive.google.com/drive/folders/' + id + ((who || email) ? '?authuser=' + encodeURIComponent(who || email) : '');

  const whoAmI = () => email;

  root.ShelfData = { keepLost, isPrivate: id => !!PRIV[id], signIn, signedIn, signOut, createShelf, findShelf, loadShelf, saveCells, sheetUrl, upgradeSheet, addBooks, clearRow, clearRows, addSkip, removeSkip, setSetting, findNotes, makeNotes, loadNotes, saveNote, saveNotes, whoAmI, rowOf, bookOf, BOOK_COLS, backupNow, backupList, folderUrl, BK_KEEP, fpDiff };
})(this);
