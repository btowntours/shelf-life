/* Shelf Life: the welcome page, the setup wizard, and deciding which shelf to show. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n).toLocaleString('en-US');
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const params = new URLSearchParams(location.search);
  let Data = window.ShelfData;

  /* v38: which phone, and is this already the home screen app? iPads that say "Mac" are caught by touch. */
  const UA = navigator.userAgent || '';
  const DEV = { ios: /iPhone|iPad|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), android: /Android/i.test(UA) };
  DEV.app = () => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } };
  if (params.has('ios')) DEV.ios = true, DEV.android = false;           // for testing on a computer
  if (params.has('android')) DEV.android = true, DEV.ios = false;
  let PROMPT = null;                                                     // Chrome's own "install" prompt, when it offers one (Android, computers)
  addEventListener('beforeinstallprompt', e => { PROMPT = e; document.querySelectorAll('[data-hsinstall]').forEach(b => { b.hidden = false; }); });
  addEventListener('appinstalled', () => { PROMPT = null; document.querySelectorAll('[data-hsinstall]').forEach(b => { b.hidden = true; }); });
  const SHARE_ICON = '<svg class="hsi" viewBox="0 0 24 24" width="22" height="22" aria-label="Share button" role="img"><path d="M12 3v12M8 7l4-4 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.5 10H6.5a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  /* How to put the site on the home screen, for this device */
  function homeHow() {
    if (DEV.app()) return '<p class="hsok">✓ You’re already using Shelf Life from your home screen.</p>';
    const btn = '<p><button class="pill hot" data-hsinstall' + (PROMPT ? '' : ' hidden') + '>Add to home screen</button></p>';
    if (DEV.ios) return '<ol class="hs">'
      + '<li>Tap the <b>Share</b> button <span class="hsib">' + SHARE_ICON + '</span>. In Safari it’s in the bar at the bottom of the screen (if you only see <b>•••</b> there, tap that first, then <b>Share</b>). In Chrome, it’s at the top, next to the address.</li>'
      + '<li>Scroll down the list and tap <b>Add to Home Screen</b>.<br><small>Not “Add to Favorites” or “Add Bookmark”: those only save a bookmark inside Safari, with no icon.</small></li>'
      + '<li>Tap <b>Add</b> at the top. Shelf Life’s icon is now on your home screen and opens full screen, like an app.</li></ol>'
      + '<p class="small">The first time you open it from the icon, tap <b>Open my shelf</b> and sign in once. iPhones keep home screen apps separate from Safari, so it doesn’t know you yet.</p>';
    if (DEV.android) return btn + '<ol class="hs"><li>Tap <b>⋮</b> at the top right of Chrome (in Samsung Internet, tap <b>≡</b> at the bottom).</li><li>Tap <b>Add to Home screen</b> (it may say <b>Install app</b>), then <b>Add</b> or <b>Install</b>.</li></ol>';
    return btn + '<p>On your phone, open your shelf’s link and come here again: Settings → Your shelf → <b>Add to your home screen</b> shows the steps for that phone.</p>'
      + '<p class="small">On this computer: in Chrome or Edge, click the install icon at the right end of the address bar, or press <b>Ctrl+D</b> (<b>⌘+D</b> on a Mac) to bookmark it.</p>';
  }
  function bindHome(root) {
    (root || document).querySelectorAll('[data-hsinstall]').forEach(b => b.onclick = async () => {
      if (!PROMPT) { b.hidden = true; return; }
      try { await PROMPT.prompt(); await PROMPT.userChoice; } catch (e) {}
      PROMPT = null; b.hidden = true;
    });
  }
  /* "Copy address" buttons anywhere on the page */
  document.addEventListener('click', e => { const c = e.target.closest('[data-copy]'); if (!c) return; e.preventDefault();
    const t = c.dataset.copy, ok = () => { c.textContent = 'Copied'; setTimeout(() => { c.textContent = 'Copy address'; }, 2500); };
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(ok, () => { try { const i = document.createElement('textarea'); i.value = t; document.body.appendChild(i); i.select(); document.execCommand('copy'); i.remove(); ok(); } catch (er) {} }); });

  /* ?mock=1 runs the whole flow with a pretend Google, for testing on any computer */
  if (params.has('mock')) {
    Data = {
      signIn: () => new Promise(r => setTimeout(r, 300)), signedIn: () => true, findShelf: async () => null,
      createShelf: async (site, books, step) => { const rv = books.some(b => b.v); for (const s of ['Making your spreadsheet', 'Adding your books'].concat(rv ? ['Putting your reviews in your private notes'] : [], ['Tidying it up', 'Opening it to people with your link'])) { step(s); await new Promise(r => setTimeout(r, 350)); }
        const notes = {}; books.forEach((b, i) => { if (b.v) notes[i + 2] = { t: b.t, a: b.a || '', v: b.v }; });
        store.set('sl_mock', { site, books: books.map(b => ({ ...b, v: '' })), notes, notesId: rv ? 'MOCKNOTES' : undefined }); return 'MOCK'; },
      loadShelf: async () => { const m = store.get('sl_mock', { site: {}, books: [] }); return { site: { ...m.site, skips: (m.skips || []).map((x, i) => ({ ...x, row: i + 2 })).filter(x => x.t) }, books: m.books.map((b, i) => ({ ...b, row: i + 2 })).filter(b => b.t) }; },
      addSkip: async (id, sk) => { await new Promise(r => setTimeout(r, 200)); const m = store.get('sl_mock', { site: {}, books: [] }); m.skips = m.skips || []; m.skips.push(sk); store.set('sl_mock', m); return m.skips.length + 1; },
      removeSkip: async (id, row) => { const m = store.get('sl_mock', { site: {}, books: [] }); (m.skips || [])[row - 2] = { t: '' }; store.set('sl_mock', m); },
      addBooks: async (id, books) => { await new Promise(r => setTimeout(r, 250)); const m = store.get('sl_mock', { site: {}, books: [] }); const start = m.books.length + 2; m.books.push(...books.map(b => ({ ...b, row: undefined }))); store.set('sl_mock', m); return start; },
      clearRow: async (id, row) => { const m = store.get('sl_mock', { site: {}, books: [] }); m.books[row - 2] = { t: '' }; store.set('sl_mock', m); },
      clearRows: async (id, rows) => { await new Promise(r => setTimeout(r, 200)); const m = store.get('sl_mock', { site: {}, books: [] }); rows.forEach(row => { m.books[row - 2] = { t: '' }; }); store.set('sl_mock', m); },
      sheetUrl: () => '#',
      saveCells: async (id, ups) => { await new Promise(r => setTimeout(r, 200)); const m = store.get('sl_mock', { site: {}, books: [] });
        const F = { A: 'd', B: 't', C: 'a', D: 's', E: 'n', F: 'r', G: 'st', H: 'v', I: 'p', J: 'y', K: 'f', L: 'isbn', M: 'c', N: 'k', O: 'added', P: 'subj', Q: 'pl', R: 'desc', S: 'fs', T: 'img' };
        ups.forEach(u => { const mm = u.cell.match(/^([A-Z])(\d+)/), r = +mm[2] - 2, b = m.books[r]; if (!b) return;
          let col = mm[1].charCodeAt(0); u.values.forEach(v => { const f = F[String.fromCharCode(col++)]; if (f) b[f] = (f === 'subj' || f === 'pl') ? String(v).split(' | ').filter(Boolean) : f === 'f' ? (v ? 1 : 0) : f === 'r' ? (v === 'DNF' ? 0 : v === '' ? undefined : +v) : v; }); });
        store.set('sl_mock', m); },
      setSetting: async (id, k, v) => { await new Promise(r => setTimeout(r, 200)); const m = store.get('sl_mock', { site: {}, books: [] }); m.site[k] = v; store.set('sl_mock', m); },
      findNotes: async () => (store.get('sl_mock', {}).notesId || ''),
      makeNotes: async () => { const m = store.get('sl_mock', { site: {}, books: [] }); m.notesId = 'MOCKNOTES'; m.notes = m.notes || {}; store.set('sl_mock', m); return 'MOCKNOTES'; },
      loadNotes: async () => { await new Promise(r => setTimeout(r, 150)); return { ...(store.get('sl_mock', {}).notes || {}) }; },
      saveNote: async (id, row, b, text) => { await new Promise(r => setTimeout(r, 200)); const m = store.get('sl_mock', { site: {}, books: [] }); m.notes = m.notes || {};
        if (text) m.notes[row] = { t: b.t, a: b.a || '', v: text }; else delete m.notes[row]; store.set('sl_mock', m); },
      saveNotes: async (id, items) => { await new Promise(r => setTimeout(r, 200)); const m = store.get('sl_mock', { site: {}, books: [] }); m.notes = m.notes || {};
        items.forEach(x => { if (x.text) m.notes[x.row] = { t: x.b.t, a: x.b.a || '', v: x.text }; else delete m.notes[x.row]; }); store.set('sl_mock', m); },
      upgradeSheet: async () => {}, whoAmI: () => 'test@example.com'
    };
  }
  window.ShelfDataActive = Data;

  const W = { step: 'start', site: { name: '', title: 'Shelf Life', look: 'library', font: 'marquee', bfont: 'clean', rating: 'stars10' }, source: '', books: null, kind: '', wantToo: true, err: '' };
  const STEPS = ['signin', 'you', 'books', 'check'];   // v42: no "Pick a look" step (Ink is the only look)
  const LOOKS = { library: ['Library', 'Dark walnut and brass', ['#120D0A', '#2A1F19', '#D9A84E']], leather: ['Leather', 'Deep oxblood', ['#1A0709', '#3A121A', '#E9C46A']],
    ink: ['Ink', 'Black and silver', ['#0E0E0F', '#262628', '#D9D9D9']], paperback: ['Paperback', 'Light and warm', ['#FBF6EE', '#F3EADC', '#B57A10']],
    reading: ['Reading room', 'Library green and brass', ['#0F1D16', '#1E3629', '#C9A24A']], bright: ['Bright', 'Clean white, orange-red', ['#FFFFFF', '#EAEFF5', '#E4572E']] };
  const FONTS = { marquee: ['Marquee', 'Anton,Impact,sans-serif'], deco: ['Art Deco', 'Limelight,Georgia,serif'], elegant: ['Elegant', "'Playfair Display',Georgia,serif"], typewriter: ['Typewriter', "'Special Elite','Courier New',monospace"],
    engraved: ['Engraved', 'Cinzel,Georgia,serif'], poster: ['Poster', "'Bebas Neue',Impact,sans-serif"], space: ['Space age', 'Orbitron,Arial,sans-serif'], bookplate: ['Bookplate', "'Cormorant Garamond',Georgia,serif"] };
  const BFONTS = { clean: ['Clean', 'Inter,Arial,sans-serif', 'Inter'], bookish: ['Bookish', 'Literata,Georgia,serif', 'Literata'], easy: ['Easy-read', "'Atkinson Hyperlegible',Arial,sans-serif", 'Atkinson Hyperlegible'] };
  const RATES = { stars10: ['10 stars', '★★★★★★★☆☆☆'], stars5: ['5 stars', '★★★★☆'], num: ['Number', '7.5 / 10'], thumbs: ['Thumbs', '👍 👎'] };
  const SOURCES = {
    goodreads: ['Goodreads', 'Your whole Goodreads library, with ratings, dates, shelves and reviews.', ''],
    storygraph: ['StoryGraph', 'Your StoryGraph books, with star ratings, read status and reviews.',
      '<ol><li>Open <a href="https://app.thestorygraph.com/" target="_blank" rel="noopener">The StoryGraph</a> in a new tab, open your profile menu and tap <b>Manage Account</b>.</li><li>Scroll to <b>Manage Your Data</b> and tap <b>Export StoryGraph Library</b>.</li><li>A big library can take a few minutes. When the file is ready, save it, then pick it below.</li></ol>'],
    libby: ['Libby', 'Everything you’ve borrowed from your library in Libby. You choose which ones you finished.',
      '<ol><li>Open the <b>Libby</b> app (or <a href="https://libbyapp.com/" target="_blank" rel="noopener">libbyapp.com</a>) and tap <b>Shelf</b>, then <b>Timeline</b> at the top.</li><li>Tap <b>Actions</b> → <b>Export Timeline</b>.</li><li>Choose the spreadsheet (CSV) option and save the file. On some phones you choose <b>Data (JSON)</b> instead, then save the page that opens (⋮ → Download): that works too.</li><li>Come back to this tab and pick the file below. It’s usually in Downloads, named something like libbytimeline-all-loans.</li></ol>'
      + '<p class="small"><b>Highlights and tags too:</b> in Import more books you can pick several Libby files at once. Add a book’s Reading Journey (open the book’s Reading Journey → Actions → Export Reading Data → Data) and its highlights and notes go into that book’s private note. Add a tag (Tags → pick a tag → Actions → Export Tag) and the tag becomes a #hashtag on its books.</p>'],
    csv: ['Another spreadsheet', 'Your own list in Google Sheets, Excel or anything that saves a CSV file.',
      '<ol><li>In your spreadsheet, choose <b>File → Download → CSV</b> (Excel: <b>Save As → CSV</b>).</li><li>Pick the file below. Shelf Life looks for columns like Title, Author, Rating, Date read, Status, Series and Review.</li></ol>'],
    list: ['Paste a list', 'Type or paste titles, one per line. Add “by Author” to help find covers. A pasted Goodreads export works too.', ''],
    empty: ['Start empty', 'Begin with a fresh shelf and add books as you read them.', '']
  };
  /* v38: Goodreads steps for the phone you're on (iPhones download differently, and the Goodreads app grabs links) */
  const GR_URL = 'https://www.goodreads.com/review/import';
  SOURCES.goodreads[2] = (() => {
    const link = '<a href="' + GR_URL + '" target="_blank" rel="noopener">Goodreads’ Import and export page</a>';
    if (DEV.ios) return '<p class="small" style="margin-top:0"><b>Steps for iPhone.</b> These are for Safari. A computer is quicker if you have one handy.</p><ol>'
      + '<li>Open ' + link + '. It opens in a new tab. Sign in if it asks.<br><small>If the Goodreads app opens instead, come back here, tap <button class="link" data-copy="' + GR_URL + '">Copy address</button>, and paste it into Safari’s address bar. A typed address always stays in Safari.</small></li>'
      + '<li>If you don’t see an <b>Export Library</b> button, tap the page menu at the left of the address bar (<b>aA</b>, or <b>•••</b> on newer iPhones) and choose <b>Request Desktop Website</b>.</li>'
      + '<li>Tap <b>Export Library</b>. A big library can take a minute: wait for a dated link (“Your export from …”) to appear, then tap it. When Safari asks, tap <b>Download</b>.<br><small>If it opens a page full of text and commas instead, that’s your list. Use the paste box at the bottom of these steps.</small></li>'
      + '<li>Come back to this tab and tap <b>Choose file</b> below, then <b>Choose File</b> (or <b>Browse</b>), open <b>Downloads</b>, and pick <b>goodreads_library_export.csv</b>.<br><small><b>Can’t find it?</b> In that file window, type <b>goodreads</b> in the <b>Search</b> box at the top. Or in Safari, tap the <b>↓</b> (or <b>aA</b>) at the left of the address bar, then <b>Downloads</b>, to see where it went. It’s also in the <b>Files</b> app under <b>Browse → iCloud Drive → Downloads</b> (or <b>On My iPhone → Downloads</b>).</small></li></ol>';
    if (DEV.android) return '<ol><li>Open <a href="https://www.goodreads.com/review/import" target="_blank" rel="noopener">Goodreads’ Import and export page</a>. It opens in a new tab, so this page stays put. Sign in if it asks.</li><li>If the Goodreads app opens instead of your browser, its download link won’t work. Open the page in a private (Incognito) tab, which keeps it in the browser, or use a computer. If you don’t see an <b>Export Library</b> button, turn on <b>Desktop site</b> in the browser menu (⋮).</li><li><small><b>Tip:</b> on many Android phones you can long-press that link and open it in split screen, so you can export and come back here without switching apps.</small></li><li>Tap <b>Export Library</b>. A big library can take a minute: wait for a dated link (“Your export from …”) to appear, then tap it to save the file. If it opens a page full of text and commas instead, that’s your list: use the paste box at the bottom of these steps.</li><li>Come back to this tab and pick the file below. It’s usually in Downloads, named goodreads_library_export.csv.<br><small><b>Can’t find it?</b> In the file window, tap ☰ and pick <b>Downloads</b>, or tap the search icon and type <b>goodreads</b>. Your browser’s menu (⋮) → <b>Downloads</b> shows it too.</small></li></ol>';
    return '<ol><li>Open ' + link + '. It opens in a new tab, so this page stays put. Sign in if it asks.</li>'
      + '<li>Click <b>Export Library</b>. A big library can take a minute: wait for a dated link (“Your export from …”) to appear, then click it to save the file.</li>'
      + '<li>Come back to this tab and pick the file below. It’s usually in Downloads, named goodreads_library_export.csv.<br><small><b>Can’t find it?</b> Your browser’s downloads list shows it: press <b>Ctrl+J</b> (<b>⌥⌘L</b> in Safari on a Mac). Or type <b>goodreads</b> in the search box of the file window.</small></li></ol>'
      + '<p class="small"><b>On a phone?</b> Open this page on the phone and these steps change to match it.</p>';
  })();

  /* ink test 25: when Goodreads (or StoryGraph) shows the export as a page of text, paste it */
  const PASTEY = { goodreads: 1, storygraph: 1 };
  const pasteBox = (k, id, val) => !PASTEY[k] ? '' : '<div class="orpaste"><div class="h3">Or paste it</div><p class="small" style="margin-top:0"><b>Got a page full of text instead of a file?</b> That’s your list. '
    + (DEV.ios || DEV.android ? 'Press and hold on the text, tap <b>Select All</b>, then <b>Copy</b>.' : 'Click in it, press <b>Ctrl+A</b> (<b>⌘A</b> on a Mac), then <b>Ctrl+C</b> (<b>⌘C</b>).')
    + ' Come back here and paste it into this box.</p><textarea id="' + id + '" rows="4" placeholder="Paste here" aria-label="Paste your ' + SOURCES[k][0] + ' list">' + esc(val || '') + '</textarea></div>';
  const pasteBad = (r, k, text) => !String(text || '').trim() ? 'Pick your file, or paste your list into the box first.'
    : PASTEY[k] && r.kind !== k ? 'That doesn’t look like the ' + SOURCES[k][0] + ' export. ' + (k === 'goodreads' ? 'It starts with “Book Id,Title,Author”. ' : '') + 'Copy the whole page, from the very top. To bring in a plain list of titles instead, pick Paste a list.'
    : !r.books.length ? 'Couldn’t find any books in that.' : '';

  /* ink test 25: remember where the setup was, so a trip to Goodreads (or a reload) doesn't start over */
  const WIZ_KEEP = 3 * 864e5;
  function saveWiz() {
    if (W.step === 'done') { store.set('sl_wiz', null); return; }
    if (!['you', 'books', 'check'].includes(W.step)) return;
    const p = String(W.paste || '');
    store.set('sl_wiz', { t: Date.now(), step: W.step === 'check' ? 'books' : W.step, site: W.site, source: W.source, returning: !!W.returning, wantToo: W.wantToo, paste: p.length < 1.5e6 ? p : '' });
  }
  function resumeWiz() {
    const w = store.get('sl_wiz', null);
    if (!w || !w.step || Date.now() - (w.t || 0) > WIZ_KEEP) { store.set('sl_wiz', null); return false; }
    Object.assign(W.site, w.site || {}); W.source = w.source || ''; W.returning = !!w.returning; W.paste = w.paste || ''; if (w.wantToo === false) W.wantToo = false;
    W.note = 'Picked up where you left off.'; wizard(w.step); return true;
  }

  /* ---------- welcome ---------- */
  function landing() {
    document.body.className = 'mode-landing';
    $('landing').innerHTML = '<div class="plate big"><h1>Shelf Life</h1></div>'
      + '<p class="lede">Your books, on your own website.</p>'
      + '<div class="shelfart" aria-hidden="true">' + ['#7FD3D0', '#C98BE0', '#F7E07A', '#8DB4EE', '#9FD98F', '#F6A96B', '#A59BEA', '#E57373'].map((c, i) =>
        '<span style="--c:' + c + ';--h:' + [86, 100, 78, 94, 88, 100, 82, 92][i] + '%"></span>').join('') + '</div>'
      + '<ul class="points"><li><b>A cover wall of everything you read,</b> with your ratings and reviews.</li><li><b>Stats and games</b> built from your own shelf.</li><li><b>Bring your history</b> from Goodreads, StoryGraph or any spreadsheet.</li><li><b>Yours to keep.</b> Your books live in a Google Sheet in your own Drive. Free, no ads.</li></ul>'
      + (DEV.app() ? '<button class="cta" id="mine">Open my shelf</button>'
        + '<p class="small">Sign in with the Google account your shelf is in.</p>'
        + '<p class="small"><button class="link" id="go">New here? Start a shelf</button></p>'
      : '<button class="cta" id="go">Start my shelf</button>'
        + '<p class="small">Takes about two minutes, on your phone or a computer.</p>'
        + '<p class="small"><button class="link" id="mine">Already have a shelf? Sign in</button></p>')
      + '<p class="small lfoot" style="margin-top:28px"><a href="about.html" style="color:inherit">About</a> · <a href="privacy.html" style="color:inherit">Privacy policy</a> · Sheetcake Apps</p>';
    $('go').onclick = () => { store.set('sl_wiz', null); wizard('signin'); };
    $('mine').onclick = () => { W.returning = true; wizard('signin'); };
  }

  /* ---------- wizard ---------- */
  function wizard(step) {
    if (step) W.step = step;
    saveWiz();
    document.body.className = 'mode-setup';
    applyLook();
    const i = STEPS.indexOf(W.step), dots = i >= 0 ? '<div class="dots" aria-label="Step ' + (i + 1) + ' of ' + STEPS.length + '">' + STEPS.map((s, j) => '<i class="' + (j < i ? 'done' : j === i ? 'on' : '') + '"></i>').join('') + '<span>Step ' + (i + 1) + ' of ' + STEPS.length + '</span></div>' : '';
    const v = VIEWS[W.step]();
    $('setup').innerHTML = '<div class="wcard">' + dots + '<h2>' + v.h + '</h2>' + (W.err ? '<p class="err" role="alert">' + esc(W.err) + '</p>' : '') + (W.note ? '<p class="small wnote">' + esc(W.note) + ' <button class="link" id="wfresh">Start over</button></p>' : '') + v.body + '</div>'
      + '<div class="wfoot">' + (v.back ? '<button class="pill" id="back">Back</button>' : '<span></span>') + (v.next ? '<button class="pill hot" id="next"' + (v.nextOff ? ' disabled' : '') + '>' + v.next + '</button>' : '') + '</div>';
    if ($('back')) $('back').onclick = () => { W.err = ''; wizard(v.back); };
    if ($('next')) $('next').onclick = () => { W.err = ''; v.go(); };
    if ($('wfresh')) $('wfresh').onclick = () => { store.set('sl_wiz', null); location.reload(); };
    W.note = '';
    if (v.bind) v.bind();
    window.scrollTo(0, 0);
    const f = $('setup').querySelector('input:not([type=file]),textarea'); if (f && innerWidth > 700) f.focus();
  }
  function applyLook() {
    document.body.dataset.look = W.site.look;
    document.documentElement.style.setProperty('--tfont', FONTS[W.site.font][1]); document.body.dataset.font = W.site.font;
    document.documentElement.style.setProperty('--bfont', BFONTS[W.site.bfont][1]);
    const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.content = LOOKS[W.site.look][2][0];
  }
  const VIEWS = {
    signin: () => ({
      h: W.returning ? 'Sign in to find your shelf' : 'First, sign in with Google',
      body: '<p>Shelf Life keeps your books in a Google Sheet in <b>your own</b> Google Drive, so they’re always yours.</p>'
        + '<p class="small">Google will ask to let Shelf Life “see, edit, create and delete only the specific Google Drive files you use with this app.” That means only the Shelf Life spreadsheet it makes for you. It can’t see anything else in your Drive.</p>'
        + '<button class="gbtn" id="gsign"><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.6A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.6l-7.8-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>Sign in with Google</button>',
      back: null,
      bind: () => { $('gsign').onclick = async () => {
        $('gsign').disabled = true; $('gsign').lastChild.textContent = 'Waiting for Google…';
        try {
          await Data.signIn();
          const found = await Data.findShelf().catch(() => null);
          if (found) { W.found = found; wizard('found'); }
          else if (W.returning) { W.err = 'This Google account doesn’t have a Shelf Life yet. Let’s make one.'; W.returning = false; wizard('you'); }
          else wizard('you');
        } catch (e) { W.err = e.message; wizard('signin'); }
      }; }
    }),
    found: () => ({
      h: 'Welcome back',
      body: '<p>This Google account already has a shelf: <b>' + esc(W.found.name) + '</b>.</p>',
      back: null, next: 'Open my shelf', go: () => { store.set('sl_mine', W.found.id); openShelf(W.found.id); },
      bind: () => { $('setup').querySelector('.wcard').insertAdjacentHTML('beforeend', '<p class="small"><button class="link" id="fresh">Make a new shelf instead</button></p>'); $('fresh').onclick = () => wizard('you'); }
    }),
    you: () => ({
      h: 'About you',
      body: '<label class="fld">Your first name<input id="nm" autocomplete="given-name" maxlength="40" value="' + esc(W.site.name) + '" placeholder="Your name"><small>Shown on your site as “read by …”.</small></label>'
        + '<label class="fld">Your site’s title<input id="tt" maxlength="40" value="' + esc(W.site.title) + '"><small>The big title at the top. Keep it, or make it yours, like “Your Name’s Books”.</small></label>',
      back: 'signin', next: 'Next',
      go: () => { W.site.name = $('nm').value.trim(); W.site.title = $('tt').value.trim() || 'Shelf Life'; wizard('books'); }
    }),
    look: () => ({
      h: 'Pick a look',
      body: '<div class="plate preview"><h1 id="pvt">' + esc(W.site.title) + '</h1><div class="sub">1,234 books</div><div class="by">read by ' + esc(W.site.name || 'you') + '</div></div>'
        + group('Theme', LOOKS, 'look', (v) => '<span>' + v[1] + '</span><div class="sw">' + v[2].map(c => '<i style="background:' + c + '"></i>').join('') + '</div>')
        + group('Title font', FONTS, 'font', null)
        + group('Body font', BFONTS, 'bfont', v => '<span style="font-family:' + v[1].replace(/"/g, "'") + '">' + v[2] + '</span>')
        + group('Ratings show as', RATES, 'rating', (v) => '<span class="rs">' + v[1] + '</span>')
        + '<p class="small">You can change all of this later.</p>',
      back: 'you', next: 'Next', go: () => wizard('books'),
      bind: () => $('setup').querySelectorAll('.opt').forEach(o => o.onclick = () => { W.site[o.dataset.k] = o.dataset.v; wizard('look'); })
    }),
    books: () => {
      const s = SOURCES[W.source];
      return {
        h: 'Bring your books',
        body: '<p>Where are the books you’ve already read?</p><div class="opts one">' + Object.entries(SOURCES).map(([k, v]) =>
          '<button class="opt' + (W.source === k ? ' on' : '') + '" data-src="' + k + '"><b>' + v[0] + '</b><span>' + v[1] + '</span></button>').join('') + '</div>'
          + (s && (W.source === 'goodreads' || W.source === 'storygraph' || W.source === 'csv' || W.source === 'libby') ? '<div class="how" id="how"><div class="h3">How to get your file</div>' + s[2]
            + '<label class="filebtn">Choose file<input type="file" id="file" accept=".csv,.json,text/csv,application/json,text/plain"></label><span class="small" id="fname"></span>' + pasteBox(W.source, 'paste', W.paste)
            + '<p class="small stuck"><b>Stuck?</b> No problem. Go back up and pick <b>Start empty</b>, finish setting up, and bring your books in later from your shelf: Settings → Import → <b>Import more books</b>.</p></div>' : '')
          + (W.source === 'list' ? '<div class="how" id="how"><label class="fld">One book per line<textarea id="paste" rows="8" placeholder="Project Hail Mary by Andy Weir&#10;The Hobbit by J.R.R. Tolkien&#10;Dune">' + esc(W.paste || '') + '</textarea></label></div>' : ''),
        back: 'you', next: W.source === 'empty' ? 'Next' : W.source === 'list' || PASTEY[W.source] ? 'Check my list' : null,
        go: () => {
          if (W.source === 'empty') { W.books = []; W.kind = 'empty'; wizard('check'); return; }
          W.paste = $('paste').value; const r = ShelfImport.importText(W.paste, 'list');
          if (PASTEY[W.source]) { const bad = pasteBad(r, W.source, W.paste); if (bad) { W.err = bad; wizard('books'); return; } }
          if (!r.books.length) { W.err = 'Type at least one title.'; wizard('books'); return; }
          W.books = r.kind === 'list' ? r.books : ShelfImport.dedupe(r.books); W.kind = r.kind; W.kindName = r.name; wizard('check');
        },
        bind: () => {
          $('setup').querySelectorAll('[data-src]').forEach(o => o.onclick = () => { W.source = o.dataset.src; wizard('books'); setTimeout(() => { const h = $('how'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50); });
          if ($('paste')) $('paste').oninput = e => { W.paste = e.target.value; clearTimeout(W.pt); W.pt = setTimeout(saveWiz, 400); };
          if ($('file')) $('file').onchange = e => {
            const f = e.target.files[0]; if (!f) return;
            $('fname').textContent = 'Reading ' + f.name + '…';
            const rd = new FileReader();
            rd.onload = () => {
              const r = ShelfImport.importText(String(rd.result));
              if (!r.books.length) { W.err = 'Couldn’t find any books in that file. Is it the CSV export?'; wizard('books'); return; }
              W.books = ShelfImport.dedupe(r.books); W.kind = r.kind; W.kindName = r.name; wizard('check');
            };
            rd.onerror = () => { W.err = 'Couldn’t read that file.'; wizard('books'); };
            rd.readAsText(f);
          };
        }
      };
    },
    check: () => {
      const B = W.books || [], s = ShelfImport.summary(B);
      const add = W.wantToo ? B : B.filter(b => b.st !== 'Want to read');
      return {
        h: W.kind === 'empty' ? 'Ready to build' : 'Here’s what I found',
        body: W.kind === 'empty' ? '<p>Your shelf will start empty. You can add books from your site, or type them into your spreadsheet.</p>'
          : '<p>From ' + esc(W.kindName) + ':</p><div class="tiles">' + [['Read', s.Read], ['Reading now', s.Reading], ['Want to read', s['Want to read']], ['Didn’t finish', s.DNF]].map(t =>
            '<div class="st"><b>' + fmt(t[1]) + '</b><span>' + t[0] + '</span></div>').join('') + '</div>'
            + '<p class="small">' + [fmt(s.rated) + ' with ratings', fmt(s.dated) + ' with the date you read them', fmt(s.reviews) + ' with reviews', fmt(s.series) + ' in a series'].join(' · ') + '</p>'
            + (s.reviews ? '<p class="small">Your reviews go into your private notes, so only you see them. You can make any of them public later from the book’s Edit box.</p>' : '')
            + (s['Want to read'] ? '<label class="tick"><input type="checkbox" id="want"' + (W.wantToo ? ' checked' : '') + '><span>Bring my ' + fmt(s['Want to read']) + ' “want to read” ' + (s['Want to read'] === 1 ? 'book' : 'books') + ' too<small>They’ll fill your TBR, not your cover wall.</small></span></label>' : '')
            + '<div class="h3">A few of them</div><ul class="peek">' + B.filter(b => b.st !== 'Want to read').slice(0, 6).concat(B.filter(b => b.st !== 'Want to read').length ? [] : B.slice(0, 6)).map(b =>
              '<li><b>' + esc(b.t) + '</b>' + (b.a ? ' <span>by ' + esc(b.a) + '</span>' : '') + (b.r === 0 ? ' <em>DNF</em>' : b.r ? ' <em>' + (Math.round(b.r * 10) / 10) + '/10</em>' : '') + '</li>').join('') + '</ul>'
            + (s.noAuthor ? '<p class="small">' + fmt(s.noAuthor) + ' have no author, so their covers may be harder to find.</p>' : ''),
        back: 'books', next: W.kind === 'empty' ? 'Build my shelf' : 'Build my shelf with ' + fmt(add.length) + ' books',
        go: () => build(add),
        bind: () => { if ($('want')) $('want').onchange = e => { W.wantToo = e.target.checked; wizard('check'); }; }
      };
    },
    building: () => ({ h: 'Building your shelf', body: '<ul class="prog" id="prog"></ul>', back: null }),
    done: () => ({
      h: 'Your shelf is ready',
      body: '<p>Here’s your site. Share the link with anyone you like: they can browse, but only you can change your books. The link also opens the spreadsheet behind your shelf, so keep private things in your private notes (a separate file only you can open).</p>'
        + '<div class="linkbox"><input id="mylink" readonly value="' + esc(siteLink(W.id)) + '"><button class="pill" id="copy">Copy</button></div>'
        + '<div class="how"><div class="h3" style="margin-top:0">Put it on your home screen</div>' + homeHow()
        + '<p class="small" style="margin-bottom:0">Missed it? It’s always in Settings → Your shelf → <b>Add to your home screen</b>.</p></div>'
        + (W.kind === 'empty' ? '<p class="small">Bring your books in any time: on your shelf, open Settings → Import → <b>Import more books</b>.</p>' : '')
        + '<p class="small">Your books are in a spreadsheet called <b>' + esc(W.site.title) + '</b> in your Google Drive. <a href="' + esc(Data.sheetUrl(W.id)) + '" target="_blank" rel="noopener">Open it</a> any time to fix or add things.</p>',
      back: null, next: 'Open my shelf', go: () => openShelf(W.id),
      bind: () => { bindHome($('setup')); $('copy').onclick = () => { const i = $('mylink'); i.select(); (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).then(() => { $('copy').textContent = 'Copied'; }, () => { document.execCommand && document.execCommand('copy'); $('copy').textContent = 'Copied'; }); }; }
    })
  };
  function group(name, map, k, extra) {
    return '<div class="h3">' + name + '</div><div class="opts">' + Object.entries(map).map(([id, v]) =>
      '<button class="opt' + (W.site[k] === id ? ' on' : '') + '" data-k="' + k + '" data-v="' + id + '"><b' + (k === 'font' ? ' style="font-family:' + v[1].replace(/"/g, "'") + ';font-weight:400;font-size:20px;letter-spacing:.04em"' : k === 'bfont' ? ' style="font-family:' + v[1].replace(/"/g, "'") + ';font-size:17px"' : '') + '>' + esc(v[0]) + '</b>' + (extra ? extra(v) : '') + '</button>').join('') + '</div>';
  }
  async function build(books) {
    wizard('building');
    const prog = $('prog'), steps = [];
    const step = t => { steps.forEach(li => li.className = 'ok'); const li = document.createElement('li'); li.textContent = t; li.className = 'now'; prog.appendChild(li); steps.push(li); };
    try {
      if (!Data.signedIn()) await Data.signIn();
      W.id = await Data.createShelf(W.site, books, step);
      steps.forEach(li => li.className = 'ok');
      store.set('sl_mine', W.id);
      wizard('done');
    } catch (e) {
      W.err = e.message + (/sign in/i.test(e.message) ? '' : ' Nothing was lost; try again.');
      wizard('check');
    }
  }
  const siteLink = id => location.origin + location.pathname + '?shelf=' + encodeURIComponent(id) + (params.has('mock') ? '&mock=1' : '');

  /* ---------- a copy of each shelf on this device, for browsing offline ---------- */
  const COPIES = 'shelf-copies', copyUrl = id => 'shelf-copy/' + encodeURIComponent(id);
  async function saveCopy(id, data) {
    try {
      const c = await caches.open(COPIES);
      await c.put(copyUrl(id), new Response(JSON.stringify({ at: Date.now(), books: data.books, site: data.site }), { headers: { 'Content-Type': 'application/json' } }));
      const ids = [id].concat(store.get('sl_copies', []).filter(x => x !== id));   // keep the last 3 shelves looked at
      for (const old of ids.slice(3)) await c.delete(copyUrl(old));
      store.set('sl_copies', ids.slice(0, 3));
    } catch (e) {}
  }
  async function getCopy(id) {
    try { const r = await (await caches.open(COPIES)).match(copyUrl(id)); return r ? await r.json() : null; } catch (e) { return null; }
  }
  const slow = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Google took too long to answer.')), ms))]);

  /* ---------- showing a shelf ---------- */
  async function openShelf(id) {
    document.body.className = 'mode-shelf';
    $('grid').innerHTML = '<p class="soon" style="grid-column:1/-1;text-align:center">Opening the shelf…</p>';
    store.set('sl_last', id);
    const go = (books, site, copyAt) => {
      const mine = store.get('sl_mine', '') === id;
      window.Shelf.start(books, { ...site, email: '', mine, id, sheetUrl: Data.sheetUrl(id), link: siteLink(id), copyAt });
      // ink test 58: sheets made before this kept the owner's email on the Settings tab, which anyone with the sheet's link can see: blank it
      if (mine && site.email && Data.signedIn && Data.signedIn()) Data.setSetting(id, 'email', '').catch(() => {});
    };
    let err = null;
    if (navigator.onLine !== false) {
      try { const got = await slow(Data.loadShelf(id), 12000); go(got.books, got.site); saveCopy(id, got); return; }
      catch (e) { err = e; }
      if (err.priv && navigator.onLine) {   // AQ (review M2): the sheet isn't shared. Its owner signs in to open it.
        const mineNow = store.get('sl_mine', '') === id;
        $('grid').innerHTML = '<p class="soon" style="grid-column:1/-1;text-align:center">' + (mineNow ? 'Your shelf is private. Sign in with Google to open it.<br><br><button class="pill hot" id="privsign">Sign in</button><span id="priverr" class="err" style="margin-top:10px" hidden></span>' : esc(err.message)) + '</p>';
        if ($('privsign')) $('privsign').onclick = () => Data.signIn().then(() => openShelf(id), e => { $('priverr').textContent = e.message; $('priverr').hidden = false; $('priverr').style.display = 'block'; });
        return;
      }
      if (/isn’t shared/.test(err.message) && navigator.onLine) { $('grid').innerHTML = '<p class="soon" style="grid-column:1/-1;text-align:center">' + esc(err.message) + '</p>'; return; }
    }
    const copy = await getCopy(id);
    if (copy) { go(copy.books, copy.site, copy.at); return; }
    $('grid').innerHTML = '<p class="soon" style="grid-column:1/-1;text-align:center">' + (navigator.onLine === false
      ? 'You’re offline, and this shelf hasn’t been saved on this device yet. Open it once with a connection and it will work offline after that.'
      : esc(err ? err.message : 'Couldn’t open this shelf.')) + '</p>';
  }

  /* ---------- start ---------- */
  const want = params.get('shelf'), mine = store.get('sl_mine', '');
  if (params.has('demo')) { document.body.className = 'mode-shelf'; fetch('books.json').then(r => r.json()).then(b => window.Shelf.start(b, { name: 'Daniel', demo: true })); }
  else if (want) openShelf(want);
  else if (mine) openShelf(mine);
  else if (params.has('app') && store.get('sl_last', '')) openShelf(store.get('sl_last', ''));   // opened from the home screen
  else if (!resumeWiz()) landing();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1'))
    addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {}));   // v39: check for a new version every visit
  window.ShelfSetup = { landing, SOURCES, homeHow, bindHome, DEV, pasteBox, pasteBad, startOver: () => { store.set('sl_mine', null); store.set('sl_wiz', null); landing(); } };
})();
