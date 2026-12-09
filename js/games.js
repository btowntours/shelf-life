/* Shelf Life games. Every game is made from the books on the shelf being looked at,
   so they work for the owner and for visitors, and offline once the shelf is saved.
   Best scores are kept on each device (localStorage "sl_games", per shelf). */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  let C = null;            // the shelf's books and helpers, from index.html (window.Shelf.ctx)
  let T = 0;               // the running timer, if any
  const rnd = n => Math.floor(Math.random() * n);
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const esc = s => C.esc(s), fmt = n => C.fmt(n);
  const info = b => C.OL[C.key(b)] || {};
  const pages = b => b.p || info(b).p || 0;
  const year = b => b.y || info(b).y || 0;
  const firstLine = b => String(b.fs || info(b).fs || '').trim();
  const descOf = b => String(b.desc || info(b).desc || '').trim();
  const coverUrl = b => { const o = info(b), ol = c => 'https://covers.openlibrary.org/b/id/' + c + '-M.jpg';
    return b.img || (b.c ? ol(b.c) : '') || o.img || (o.c ? ol(o.c) : ''); };
  const fullD = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  const dateTxt = d => { const p = String(d || '').split('-'); return p.length === 3 ? C.MON[p[1] - 1] + ' ' + Number(p[2]) + ', ' + p[0] : ''; };
  const who = () => C.SITE.mine ? 'you' : (C.SITE.name || 'they');
  const STOP = new Set('the a an of and in on to for with at by from is it its his her my your our their this that into over under who what when where why how not no'.split(' '));
  const stopTimer = () => { clearInterval(T); clearTimeout(T); T = 0; };

  /* One copy of each book (the same title read twice only counts once) */
  function shelf() {
    const seen = new Set();
    return C.BOOKS.filter(b => { if (!b.t || b.gone) return false; const k = C.norm(b.t) + '|' + C.lastName(b.a); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  /* ---------- best scores ---------- */
  function best(id) { return ((C.store.get('sl_games', {}) || {})[C.SITE.id || 'demo'] || {})[id]; }
  function setBest(id, v, lower) {
    const all = C.store.get('sl_games', {}) || {}, k = C.SITE.id || 'demo', m = all[k] || (all[k] = {}), old = m[id];
    if (old !== undefined && (lower ? v >= old : v <= old)) return false;
    m[id] = v; C.store.set('sl_games', all); return lower || v > 0;
  }
  const clock = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

  /* ---------- the games ---------- */
  const GAMES = [
    { id: 'name', ico: '🔎', name: 'Name That Book', blurb: 'Read the clues, pick the book.', ok: b => descOf(b).length >= 80 || clueFacts(b).length >= 2, need: 8,
      short: 'Needs a few more books with descriptions.', best: v => v + ' of 8', play: nameThat },
    { id: 'longer', ico: '📏', name: 'Which Is Longer?', blurb: 'Two books. Tap the one with more pages. How long can you keep going?', ok: b => pages(b) >= 40, need: 6,
      short: 'Needs more books with page counts.', best: v => v + ' in a row', play: () => duel('longer') },
    { id: 'first', ico: '📅', name: 'Which Came Out First?', blurb: 'Two books. Tap the one published first. How long can you keep going?', ok: b => year(b) > 0, need: 6,
      short: 'Needs more books with a publishing year.', best: v => v + ' in a row', play: () => duel('first') },
    { id: 'timeline', ico: '🧭', name: 'Timeline', blurb: 'Put five books in order: when they came out, or when they were read.', ok: b => year(b) > 0 || fullD(b.d), need: 8,
      short: 'Needs more books with a year or a date read.', best: v => v + ' of 25', play: () => timelineStart() },
    { id: 'cover', ico: '🖼️', name: 'Cover Reveal', blurb: 'A blurry cover comes into focus. Name it fast for more points.', ok: b => !!coverUrl(b), need: 6,
      short: 'Needs more books with covers.', best: v => v + ' of 40', play: coverReveal },
    { id: 'line', ico: '❝', name: 'First Line', blurb: 'Which book starts like this?', ok: b => firstLine(b).length > 15, need: 4,
      short: 'Needs more first lines. They come from Open Library as books are looked up.', best: v => v + ' right', play: firstLineGame },
    { id: 'cross', ico: '✏️', name: 'Crossword', blurb: 'A fresh crossword from the authors, titles and series on this shelf.', ok: null, need: 12,
      short: 'Needs a bigger shelf.', best: v => 'solved in ' + clock(v), play: crossword }
  ];
  const game = id => GAMES.find(g => g.id === id);

  function open() { C = window.Shelf.ctx(); stopTimer(); menu(); }
  function menu() {
    stopTimer();
    const L = shelf(), nCross = crossWords(L).length;
    let locked = 0;
    $('gbody').innerHTML = '<p class="gintro">Made from ' + (C.SITE.mine ? 'your shelf' : C.SITE.name ? esc(C.SITE.name) + '’s shelf' : 'this shelf') + ' of ' + fmt(L.length) + ' books.</p><div class="gmenu">'
      + GAMES.map(g => { const n = g.ok ? L.filter(g.ok).length : nCross, ok = n >= g.need, b = best(g.id); if (!ok) locked++;
        return '<button class="gcard" data-g="' + g.id + '"' + (ok ? '' : ' disabled') + '><span class="gico" aria-hidden="true">' + g.ico + '</span><span class="gtx"><b>' + g.name + '</b><span>' + (ok ? g.blurb : g.short) + '</span>'
          + (ok && b !== undefined ? '<small>Best: ' + esc(g.best(b)) + '</small>' : '') + '</span></button>'; }).join('') + '</div>'
      + (locked && C.SITE.mine ? '<p class="small">Some games need more book details. Settings → “Fill in my books” looks up covers, page counts, years and first lines for your whole shelf.</p>' : '');
    $('gbody').querySelectorAll('[data-g]').forEach(el => el.onclick = () => game(el.dataset.g).play());
    if (C.mdl) C.mdl.into($('gbody'));   // v35: the Badges section (owner only)
    $('gbody').scrollTop = 0;
  }
  function frame(g, status, body) {
    stopTimer();
    $('gbody').innerHTML = '<div class="gtop"><button class="link" id="gback">← All games</button><b>' + g.name + '</b><span id="gstat">' + status + '</span></div><div id="gplay">' + body + '</div>';
    $('gback').onclick = menu;
    $('gbody').scrollTop = 0;
  }
  function result(g, big, msg, isBest, again) {
    const b = best(g.id);
    frame(g, '', '<div class="gend"><div class="gbig">' + big + '</div><p>' + msg + '</p>'
      + (isBest ? '<p class="gnew">New best!</p>' : b !== undefined ? '<p class="small">Best: ' + esc(g.best(b)) + '</p>' : '')
      + '<div class="acts" style="justify-content:center"><button class="pill hot" id="gagain">Play again</button><button class="pill" id="gmenu">All games</button></div></div>');
    $('gagain').onclick = again || g.play; $('gmenu').onclick = menu;
    $('gagain').focus();
  }
  const cheer = (got, max) => { const p = got / max; return p >= .9 ? 'Brilliant. ' + (C.SITE.mine ? 'You know your shelf.' : 'You know this shelf.') : p >= .7 ? 'Very good.' : p >= .4 ? 'Not bad at all.' : 'Tricky one. Try again?'; };
  const mini = b => '<div class="cov gmini">' + C.coverHtml(b) + '</div>';

  /* ---------- four-choice quizzes (Name That Book, Cover Reveal, First Line) ---------- */
  function choices(answer, L, sameAuthor) {
    const others = shuffle(L.filter(b => b !== answer && C.norm(b.t) !== C.norm(answer.t)));
    const picks = sameAuthor ? others.filter(b => b.a && b.a === answer.a).slice(0, 2) : [];
    for (const b of others) { if (picks.length >= 3) break; if (!picks.includes(b)) picks.push(b); }
    return shuffle([answer].concat(picks));
  }
  /* hooks: clue(r) → html, start(r) (after drawing), points() → points for a right answer now, max = points per question */
  function quiz(g, rounds, hooks) {
    let i = 0, got = 0;
    const max = (hooks.max || 1) * rounds.length;
    const draw = () => {
      const r = rounds[i];
      frame(g, 'Question ' + (i + 1) + ' of ' + rounds.length + ' · Score ' + got, hooks.clue(r)
        + '<div class="gopts">' + r.opts.map((b, k) => '<button class="gopt" data-o="' + k + '"><b>' + esc(b.t) + '</b><small>' + esc(b.a || '') + '</small></button>').join('') + '</div><div id="gfb" aria-live="polite"></div>');
      $('gplay').querySelectorAll('.gopt').forEach(el => el.onclick = () => pick(+el.dataset.o));
      if (hooks.start) hooks.start(r, draw);
    };
    const pick = k => {
      const r = rounds[i], right = r.opts[k] === r.b, pts = right ? (hooks.points ? hooks.points() : 1) : 0;
      stopTimer(); if (hooks.stop) hooks.stop(r);
      got += pts;
      $('gplay').querySelectorAll('.gopt').forEach((el, j) => { el.disabled = true; if (r.opts[j] === r.b) el.classList.add('right'); else if (j === k) el.classList.add('wrong'); });
      $('gstat').textContent = 'Question ' + (i + 1) + ' of ' + rounds.length + ' · Score ' + got;
      const last = i === rounds.length - 1;
      $('gfb').innerHTML = '<div class="grev">' + mini(r.b) + '<div><b class="' + (right ? 'gyes' : 'gno') + '">' + (right ? (pts > 1 ? 'Right! +' + pts : 'Right!') : 'Not this time.') + '</b>'
        + '<p>' + esc(r.b.t) + (r.b.a ? ' <span class="small">by ' + esc(r.b.a) + '</span>' : '') + '</p>' + (hooks.after ? hooks.after(r) : '')
        + '<button class="pill hot" id="gnext">' + (last ? 'See my score' : 'Next') + '</button></div></div>';
      $('gnext').onclick = () => { if (last) finish(); else { i++; draw(); } };
      $('gnext').focus({ preventScroll: true }); $('gfb').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const finish = () => result(g, got + ' <small>of ' + max + '</small>', cheer(got, max), setBest(g.id, got));
    hooks.replace = (r, draw2) => {   // a cover that wouldn't load: swap in another book, or drop the question
      const spare = (hooks.spares || []).shift();
      if (spare) { r.b = spare; r.opts = choices(spare, hooks.pool); } else { rounds.splice(i, 1); if (i >= rounds.length) { finish(); return; } }
      draw2();
    };
    draw();
  }

  /* Name That Book: the description with the title, author and series blanked out, or a few facts */
  function clueFacts(b) {
    const s = C.score(b), f = [];
    if (year(b)) f.push('Published ' + year(b));
    if (pages(b)) f.push(fmt(pages(b)) + ' pages');
    if (b.s) f.push('Book ' + (b.n || '?') + ' of a series');
    if (b.d) f.push('Read ' + (b.d.length >= 7 ? C.MON[b.d.slice(5, 7) - 1] + ' ' : '') + b.d.slice(0, 4));
    if (s) f.push((C.SITE.mine ? 'You' : (C.SITE.name || 'Rated')) + (C.SITE.mine || C.SITE.name ? ' rated it ' : ' ') + C.rateText(s));
    else if (b.st === 'DNF') f.push('Didn’t finish');
    return f;
  }
  function redact(text, b) {
    const words = new Set((b.t + ' ' + (b.s || '') + ' ' + (b.a || '')).split(/[^A-Za-z0-9À-ÿ'’]+/).map(w => w.replace(/['’]s$/i, '').toLowerCase()).filter(w => w.length >= 3 && !STOP.has(w)));
    let out = esc(text);
    if (words.size) {
      const re = new RegExp('(^|[^A-Za-z0-9À-ÿ])(' + [...words].map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')((?:[\'’]s|s)?)(?=$|[^A-Za-z0-9À-ÿ])', 'gi');
      out = out.replace(re, (m, pre, w, suf) => pre + '<span class="gred">' + '█'.repeat(Math.min(9, Math.max(3, (w + suf).length))) + '</span>');
    }
    return out;
  }
  const clip = (t, n) => { if (t.length <= n) return t; const cut = t.slice(0, n), stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? ')); return stop > n * .45 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, '') + '…'; };
  function nameThat() {
    const g = game('name'), L = shelf(), withDesc = shuffle(L.filter(b => descOf(b).length >= 80)), rest = shuffle(L.filter(b => descOf(b).length < 80 && clueFacts(b).length >= 2));
    const use = withDesc.slice(0, 8); for (const b of rest) { if (use.length >= 8) break; use.push(b); }
    const rounds = shuffle(use).map(b => ({ b, opts: choices(b, L, true) }));
    quiz(g, rounds, {
      clue: r => { const d = descOf(r.b);
        return '<p class="gq">Which book is this?</p>' + (d.length >= 80 ? '<div class="gclue">' + redact(clip(d.replace(/\s+/g, ' '), 340), r.b) + '</div>' : '')
          + '<div class="gfacts">' + clueFacts(r.b).map(f => '<span>' + esc(f) + '</span>').join('') + '</div>'; }
    });
  }

  /* Cover Reveal: the cover starts blurred and sharpens; answering sooner scores more (5 down to 1) */
  function coverReveal() {
    const g = game('cover'), L = shelf(), pool = shuffle(L.filter(b => coverUrl(b))), BLUR = [26, 17, 11, 6, 3, 0];
    const rounds = pool.slice(0, 8).map(b => ({ b, opts: choices(b, L) }));
    let stage = 0;
    const hooks = {
      max: 5, pool: L, spares: pool.slice(8),
      clue: r => '<p class="gq">Whose cover is this?</p><div class="gcover"><img id="gimg" alt="A blurred book cover" src="' + esc(coverUrl(r.b)) + '" style="filter:blur(' + BLUR[0] + 'px)"></div><p class="gpts" id="gpts">Loading the cover…</p>',
      start: (r, draw) => {
        stage = 0;
        const im = $('gimg'), tell = () => { $('gpts').textContent = stage >= BLUR.length - 1 ? 'Fully clear: 1 point' : 'Getting clearer… ' + (5 - stage) + ' points if you get it now'; };
        const go = () => { tell(); T = setInterval(() => { if (stage >= BLUR.length - 1) { stopTimer(); return; } stage++; im.style.filter = 'blur(' + BLUR[stage] + 'px)'; tell(); }, 1600); };
        const bad = () => { stopTimer(); hooks.replace(r, draw); };
        if (im.complete) { if (im.naturalWidth) go(); else bad(); } else { im.onload = go; im.onerror = bad; }
      },
      stop: () => { const im = $('gimg'); if (im) im.style.filter = 'none'; },
      points: () => Math.max(1, 5 - stage)
    };
    quiz(g, rounds, hooks);
  }

  /* First Line */
  function firstLineGame() {
    const g = game('line'), L = shelf(), pool = shuffle(L.filter(b => firstLine(b).length > 15)).slice(0, 8);
    quiz(g, pool.map(b => ({ b, opts: choices(b, L) })), {
      clue: r => '<p class="gq">Which book starts like this?</p><blockquote class="gline">' + esc(clip(firstLine(r.b).replace(/^["“]|["”]$/g, ''), 420)) + '</blockquote>'
    });
  }

  /* ---------- Which Is Longer? / Which Came Out First? : keep a streak going ---------- */
  function duel(id) {
    const g = game(id), longer = id === 'longer', val = longer ? pages : year, L = shelf().filter(g.ok), used = new Set();
    let streak = 0;
    const pair = () => {
      for (let t = 0; t < 400; t++) {
        const a = L[rnd(L.length)], b = L[rnd(L.length)]; if (a === b) continue;
        const va = val(a), vb = val(b); if (va === vb) continue;
        if (longer && Math.abs(va - vb) < Math.max(12, .06 * Math.max(va, vb))) continue;
        const k = Math.min(a.i, b.i) + '-' + Math.max(a.i, b.i); if (used.has(k) && t < 300) continue;
        used.add(k); return [a, b];
      }
      return null;
    };
    const over = (p) => result(g, streak + ' <small>in a row</small>', streak >= 10 ? 'What a run.' : streak >= 5 ? 'Nice streak.' : 'Have another go.', setBest(id, streak));
    const round = () => {
      const p = pair(); if (!p) { over(); return; }
      frame(g, 'Streak: ' + streak, '<p class="gq">' + (longer ? 'Which book is longer?' : 'Which came out first?') + '</p><div class="gduel">'
        + p.map((b, k) => '<button class="gside" data-s="' + k + '"><div class="cov">' + C.coverHtml(b) + '</div><b>' + esc(b.t) + '</b><small>' + esc(b.a || '') + '</small><span class="gval"></span></button>').join('<span class="gvs">or</span>')
        + '</div><div id="gfb" aria-live="polite"></div>');
      const win = longer ? (val(p[0]) > val(p[1]) ? 0 : 1) : (val(p[0]) < val(p[1]) ? 0 : 1);
      $('gplay').querySelectorAll('.gside').forEach(el => el.onclick = () => {
        const k = +el.dataset.s, right = k === win;
        $('gplay').querySelectorAll('.gside').forEach((x, j) => { x.disabled = true; x.querySelector('.gval').textContent = longer ? fmt(val(p[j])) + ' pages' : 'Published ' + val(p[j]);
          x.classList.add(j === win ? 'right' : j === k ? 'wrong' : 'other'); });
        if (right) { streak++; $('gstat').textContent = 'Streak: ' + streak; }
        $('gfb').innerHTML = '<p class="gq ' + (right ? 'gyes' : 'gno') + '">' + (right ? 'Right!' : 'Not quite. That’s the end of the run.') + '</p><div class="acts" style="justify-content:center;margin-top:0"><button class="pill hot" id="gnext">' + (right ? 'Next pair' : 'See my score') + '</button></div>';
        $('gnext').onclick = right ? round : () => over();
        $('gnext').focus({ preventScroll: true }); $('gfb').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    };
    round();
  }

  /* ---------- Timeline: tap five books from oldest to newest ---------- */
  function timelineStart(mode) {
    const g = game('timeline'), L = shelf(), nPub = new Set(L.filter(b => year(b)).map(year)).size, nRead = new Set(L.filter(b => fullD(b.d)).map(b => b.d)).size;
    const canPub = nPub >= 8, canRead = nRead >= 8;
    if (mode || canPub !== canRead) { timeline(mode || (canPub ? 'pub' : 'read')); return; }
    frame(g, '', '<p class="gq">Put books in order by…</p><div class="gmodes"><button class="gcard" data-m="pub"><span class="gico" aria-hidden="true">📅</span><span class="gtx"><b>When they came out</b><span>Oldest publishing year first.</span></span></button>'
      + '<button class="gcard" data-m="read"><span class="gico" aria-hidden="true">📖</span><span class="gtx"><b>When ' + esc(who()) + ' read them</b><span>Earliest date read first.</span></span></button></div>');
    $('gplay').querySelectorAll('[data-m]').forEach(el => el.onclick = () => timeline(el.dataset.m));
  }
  function timeline(mode) {
    const g = game('timeline'), pub = mode === 'pub', val = pub ? year : (b => fullD(b.d) ? b.d : ''), L = shelf().filter(b => val(b));
    const ROUNDS = 5, N = 5;
    let round = 0, got = 0;
    const deal = () => { const out = [], seen = new Set(); for (const b of shuffle(L)) { if (seen.has(val(b))) continue; seen.add(val(b)); out.push(b); if (out.length === N) break; } return out; };
    const play = () => {
      const set = deal(), order = [];
      const draw = () => {
        frame(g, 'Round ' + (round + 1) + ' of ' + ROUNDS + ' · Score ' + got, '<p class="gq">Tap them from ' + (pub ? 'oldest to newest' : 'first read to last read') + '.</p><div class="gtl">'
          + set.map((b, k) => { const at = order.indexOf(k); return '<button class="grow' + (at >= 0 ? ' on' : '') + '" data-k="' + k + '"><span class="gnum">' + (at >= 0 ? at + 1 : '') + '</span>' + mini(b) + '<span class="gtx"><b>' + esc(b.t) + '</b><small>' + esc(b.a || '') + '</small></span></button>'; }).join('')
          + '</div><div class="acts" style="justify-content:center"><button class="pill hot" id="gcheck"' + (order.length < N ? ' disabled' : '') + '>Check</button><button class="pill" id="gclear"' + (order.length ? '' : ' disabled') + '>Clear</button></div>'
          + '<p class="small" style="text-align:center">Tap a numbered book again to take it back.</p>');
        $('gplay').querySelectorAll('.grow').forEach(el => el.onclick = () => { const k = +el.dataset.k, at = order.indexOf(k); if (at >= 0) order.splice(at, 1); else order.push(k); draw(); });
        $('gclear').onclick = () => { order.length = 0; draw(); };
        $('gcheck').onclick = check;
      };
      const check = () => {
        const right = set.map((b, k) => k).sort((x, y) => (val(set[x]) < val(set[y]) ? -1 : 1));
        const pts = right.filter((k, pos) => order[pos] === k).length; got += pts;
        const last = round === ROUNDS - 1;
        frame(g, 'Round ' + (round + 1) + ' of ' + ROUNDS + ' · Score ' + got, '<p class="gq ' + (pts === N ? 'gyes' : pts >= 3 ? '' : 'gno') + '">' + (pts === N ? 'Perfect! 5 of 5.' : pts + ' of ' + N + ' in the right place.') + '</p><div class="gtl">'
          + right.map((k, pos) => { const ok = order[pos] === k, b = set[k]; return '<div class="grow ' + (ok ? 'right' : 'wrong') + '"><span class="gnum">' + (pos + 1) + '</span>' + mini(b) + '<span class="gtx"><b>' + esc(b.t) + '</b><small>' + esc(pub ? String(year(b)) : dateTxt(b.d))
            + (ok ? '' : ' · you put it ' + (order.indexOf(k) + 1)) + '</small></span><span class="gmark" aria-label="' + (ok ? 'right' : 'wrong') + '">' + (ok ? '✓' : '✗') + '</span></div>'; }).join('')
          + '</div><div class="acts" style="justify-content:center"><button class="pill hot" id="gnext">' + (last ? 'See my score' : 'Next round') + '</button></div>');
        $('gnext').onclick = () => { if (last) result(g, got + ' <small>of ' + ROUNDS * N + '</small>', cheer(got, ROUNDS * N), setBest('timeline', got), () => timelineStart(mode)); else { round++; play(); } };
        $('gnext').focus();
      };
      draw();
    };
    play();
  }

  /* ---------- Crossword ---------- */
  const LET = s => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z]/g, '');
  function crossWords(L) {
    const out = new Map(), by = (b) => b.a ? ', by ' + b.a : '';
    const add = (w, clue) => { if (w.length >= 3 && w.length <= 11 && !out.has(w)) out.set(w, { w, clue }); };
    const longest = s => s.split(/\s+/).filter(w => LET(w).length >= 4 && !STOP.has(w.toLowerCase())).sort((x, y) => LET(y).length - LET(x).length)[0];
    const byA = {}; L.forEach(b => { if (b.a) (byA[b.a] = byA[b.a] || []).push(b); });
    Object.entries(byA).forEach(([a, bs]) => {
      const parts = a.split(/[,&]| and /)[0].trim().split(/\s+/).filter(p => !/^(jr|sr|ii|iii|iv)\.?$/i.test(p)); if (parts.length < 2) return;
      const top = bs.slice().sort((x, y) => (C.score(y) || 0) - (C.score(x) || 0))[0], last = parts[parts.length - 1];
      if (!LET(top.t).includes(LET(last))) add(LET(last), 'Author of “' + top.t + '”');
    });
    L.forEach(b => {
      const t = b.t.replace(/\s*[:(\[].*$/, '').trim(), words = t.split(/\s+/);
      if (words.length === 1) add(LET(t), 'Book' + by(b) + (year(b) ? ' (' + year(b) + ')' : ''));
      else if (words.length <= 7) { const w = longest(t); if (w) add(LET(w), '“' + t.replace(w, '___') + '”' + by(b)); }
      if (b.s) { const s = b.s.trim(), sw = s.split(/\s+/).length === 1 ? s : longest(s);
        if (sw) add(LET(sw), (s === sw ? 'The ___ series' : 'The “' + s.replace(sw, '___') + '” series') + by(b)); }
    });
    return [...out.values()];
  }
  function buildGrid(cands, N, target) {
    const G = new Map(), words = []; let r0 = 0, r1 = 0, c0 = 0, c1 = 0;
    const at = (r, c) => G.get(r + ',' + c);
    const fits = (w, r, c, d) => {
      const dr = d, dc = 1 - d, n = w.length;
      if (at(r - dr, c - dc) || at(r + dr * n, c + dc * n)) return -1;
      if (Math.max(r1, r + dr * (n - 1)) - Math.min(r0, r) + 1 > N || Math.max(c1, c + dc * (n - 1)) - Math.min(c0, c) + 1 > N) return -1;
      let cross = 0;
      for (let k = 0; k < n; k++) {
        const rr = r + dr * k, cc = c + dc * k, cell = at(rr, cc);
        if (cell) { if (cell.ch !== w[k] || (d ? cell.v : cell.h)) return -1; cross++; }
        else if (at(rr + dc, cc + dr) || at(rr - dc, cc - dr)) return -1;
      }
      return cross;
    };
    const place = (x, r, c, d) => {
      for (let k = 0; k < x.w.length; k++) {
        const rr = r + d * k, cc = c + (1 - d) * k, id = rr + ',' + cc, cell = G.get(id) || { r: rr, c: cc, ch: x.w[k] };
        if (d) cell.v = 1; else cell.h = 1; G.set(id, cell);
      }
      r0 = Math.min(r0, r); c0 = Math.min(c0, c); r1 = Math.max(r1, r + d * (x.w.length - 1)); c1 = Math.max(c1, c + (1 - d) * (x.w.length - 1));
      words.push({ ...x, r, c, d });
    };
    const list = cands.slice();
    place(list.shift(), 0, 0, rnd(2));
    for (let pass = 0; pass < 2 && words.length < target; pass++) {
      for (let j = 0; j < list.length && words.length < target; j++) {
        const x = list[j]; if (!x) continue;
        let bestO = null, bestS = 0;
        G.forEach(cell => { for (let k = 0; k < x.w.length; k++) { if (x.w[k] !== cell.ch) continue;
          for (const d of [0, 1]) { if (d ? cell.v : cell.h) continue;
            const r = cell.r - d * k, c = cell.c - (1 - d) * k, s = fits(x.w, r, c, d);
            if (s > 0 && s < x.w.length) { const sc = s + Math.random() * .8; if (sc > bestS) { bestS = sc; bestO = [r, c, d]; } } } } });
        if (bestO) { place(x, ...bestO); list[j] = null; }
      }
    }
    return { words, G, r0, c0, h: r1 - r0 + 1, w: c1 - c0 + 1 };
  }
  function makePuzzle(cands) {
    let bestP = null, bestScore = -1;
    for (let t = 0; t < 40; t++) {
      const order = shuffle(cands).slice(0, 70).sort((a, b) => (b.w.length + rnd(4)) - (a.w.length + rnd(4)));
      const p = buildGrid(order, 13, 14), crosses = [...p.G.values()].filter(c => c.h && c.v).length;
      const sc = p.words.length * 10 + crosses * 2 - (p.w * p.h) / 12;
      if (sc > bestScore) { bestScore = sc; bestP = p; }
    }
    // move to the top-left corner and number the squares
    const p = bestP, cells = {}, num = {};
    p.G.forEach(cell => { cells[(cell.r - p.r0) + ',' + (cell.c - p.c0)] = cell.ch; });
    let n = 0;
    for (let r = 0; r < p.h; r++) for (let c = 0; c < p.w; c++) {
      if (!cells[r + ',' + c]) continue;
      const a = !cells[r + ',' + (c - 1)] && cells[r + ',' + (c + 1)], d = !cells[(r - 1) + ',' + c] && cells[(r + 1) + ',' + c];
      if (a || d) num[r + ',' + c] = ++n;
    }
    const words = p.words.map(x => ({ w: x.w, clue: x.clue, d: x.d, r: x.r - p.r0, c: x.c - p.c0 })).map(x => ({ ...x, n: num[x.r + ',' + x.c] }))
      .sort((a, b) => a.d - b.d || a.n - b.n);
    return { h: p.h, w: p.w, cells, num, words };
  }
  function crossword() {
    const g = game('cross'), P = makePuzzle(crossWords(shelf()));
    if (P.words.length < 6) { frame(g, '', '<p class="soon">This shelf doesn’t have enough words to build a crossword yet.</p>'); return; }
    const t0 = Date.now(); let cur = { r: P.words[0].r, c: P.words[0].c, d: P.words[0].d }, helped = false, done = false;
    const wordsAt = (r, c) => P.words.filter(x => x.d ? (x.c === c && r >= x.r && r < x.r + x.w.length) : (x.r === r && c >= x.c && c < x.c + x.w.length));
    const curWord = () => wordsAt(cur.r, cur.c).find(x => x.d === cur.d) || wordsAt(cur.r, cur.c)[0];
    const cellsOf = x => [...x.w].map((ch, k) => [x.r + x.d * k, x.c + (1 - x.d) * k]);
    const inp = (r, c) => $('gplay').querySelector('input[data-r="' + r + '"][data-c="' + c + '"]');
    const avail = Math.min(560, ($('gbody').clientWidth || 360) - 34), size = Math.max(22, Math.min(40, Math.floor(avail / P.w)));
    let grid = '';
    for (let r = 0; r < P.h; r++) for (let c = 0; c < P.w; c++) {
      const id = r + ',' + c;
      grid += P.cells[id] ? '<div class="xc">' + (P.num[id] ? '<i>' + P.num[id] + '</i>' : '') + '<input data-r="' + r + '" data-c="' + c + '" maxlength="2" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next" aria-label="Row ' + (r + 1) + ', column ' + (c + 1) + '"></div>' : '<div class="xe"></div>';
    }
    const list = d => '<div><h4>' + (d ? 'Down' : 'Across') + '</h4><ol>' + P.words.map((x, k) => x.d === d ? '<li data-w="' + k + '"><b>' + x.n + '</b> ' + esc(x.clue) + ' <span>(' + x.w.length + ')</span></li>' : '').join('') + '</ol></div>';
    frame(g, '<span id="xtime">0:00</span>', '<div class="xbar" id="xclue"></div><div class="xgrid" style="--xs:' + size + 'px;grid-template-columns:repeat(' + P.w + ',var(--xs))">' + grid + '</div>'
      + '<div class="acts xbtns"><button class="pill" id="xcheck">Check</button><button class="pill" id="xword">Show word</button><button class="pill" id="xall">Show all</button><button class="pill" id="xnew">New puzzle</button></div>'
      + '<div id="gfb" aria-live="polite"></div><div class="xlists">' + list(0) + list(1) + '</div>');
    T = setInterval(() => { const el = $('xtime'); if (el && !done) el.textContent = clock(Math.round((Date.now() - t0) / 1000)); }, 1000);
    const paint = () => {
      const x = curWord(); if (!x) return;
      $('gplay').querySelectorAll('.xc').forEach(el => el.classList.remove('xw', 'xcur'));
      cellsOf(x).forEach(([r, c]) => inp(r, c).parentNode.classList.add('xw'));
      inp(cur.r, cur.c).parentNode.classList.add('xcur');
      $('xclue').innerHTML = '<b>' + x.n + ' ' + (x.d ? 'Down' : 'Across') + '</b> ' + esc(x.clue) + ' <span>(' + x.w.length + ')</span>';
      $('gplay').querySelectorAll('.xlists li').forEach(li => li.classList.toggle('on', P.words[li.dataset.w] === x));
    };
    const go = (r, c, d) => { if (d !== undefined && wordsAt(r, c).some(x => x.d === d)) cur.d = d; cur.r = r; cur.c = c; if (!wordsAt(r, c).some(x => x.d === cur.d)) cur.d = 1 - cur.d; const el = inp(r, c); paint(); if (document.activeElement !== el) el.focus({ preventScroll: false }); };
    const step = (dir) => { const x = curWord(), cs = cellsOf(x), k = cs.findIndex(([r, c]) => r === cur.r && c === cur.c), nx = cs[k + dir]; if (nx) go(nx[0], nx[1], x.d); return nx; };
    const finished = () => {
      const all = [...$('gplay').querySelectorAll('.xc input')];
      if (!all.every(el => el.value === P.cells[el.dataset.r + ',' + el.dataset.c])) return;
      done = true; stopTimer();
      const secs = Math.round((Date.now() - t0) / 1000), nb = !helped && setBest('cross', secs, true);
      all.forEach(el => { el.readOnly = true; el.parentNode.classList.add('xok'); });
      $('gfb').innerHTML = '<div class="ok" style="text-align:center"><b>' + (helped ? 'All filled in.' : 'Solved in ' + clock(secs) + '!') + '</b>' + (nb ? ' New best!' : '') + '<div class="acts" style="justify-content:center"><button class="pill hot" id="xagain">New puzzle</button></div></div>';
      $('xagain').onclick = crossword; $('gfb').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const grid$ = $('gplay').querySelector('.xgrid');
    grid$.addEventListener('focusin', e => { const el = e.target; if (el.tagName === 'INPUT') { cur.r = +el.dataset.r; cur.c = +el.dataset.c; if (!wordsAt(cur.r, cur.c).some(x => x.d === cur.d)) cur.d = 1 - cur.d; paint(); } });
    grid$.addEventListener('mousedown', e => { const el = e.target.closest('input'); if (el && document.activeElement === el && wordsAt(+el.dataset.r, +el.dataset.c).length > 1) { cur.d = 1 - cur.d; paint(); } });
    grid$.addEventListener('input', e => {
      const el = e.target, v = LET(el.value); el.parentNode.classList.remove('xbad');
      el.value = v.slice(-1); if (v) { step(1); finished(); }
    });
    grid$.addEventListener('keydown', e => {
      const el = e.target; if (el.tagName !== 'INPUT') return;
      const r = +el.dataset.r, c = +el.dataset.c, mv = { ArrowRight: [0, 1, 0], ArrowLeft: [0, -1, 0], ArrowDown: [1, 0, 1], ArrowUp: [-1, 0, 1] }[e.key];
      if (mv) { e.preventDefault(); if (cur.d !== mv[2] && wordsAt(r, c).some(x => x.d === mv[2])) { cur.d = mv[2]; paint(); return; } if (inp(r + mv[0], c + mv[1])) go(r + mv[0], c + mv[1], mv[2]); return; }
      if (e.key === 'Backspace' && !el.value) { e.preventDefault(); if (step(-1)) { const p = inp(cur.r, cur.c); if (!p.readOnly) p.value = ''; } return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const k = P.words.indexOf(curWord()), nx = P.words[(k + (e.shiftKey ? P.words.length - 1 : 1)) % P.words.length]; go(nx.r, nx.c, nx.d); }
    });
    $('gplay').querySelector('.xlists').onclick = e => { const li = e.target.closest('li'); if (!li) return; const x = P.words[li.dataset.w], empty = cellsOf(x).find(([r, c]) => !inp(r, c).value) || [x.r, x.c]; go(empty[0], empty[1], x.d); };
    $('xcheck').onclick = () => { let bad = 0; $('gplay').querySelectorAll('.xc input').forEach(el => { const wrong = el.value && el.value !== P.cells[el.dataset.r + ',' + el.dataset.c]; el.parentNode.classList.toggle('xbad', !!wrong); if (wrong) bad++; });
      $('gfb').innerHTML = '<p class="small" style="text-align:center">' + (bad ? bad + ' square' + (bad === 1 ? '' : 's') + ' to fix (marked in red).' : 'Everything so far is right.') + '</p>'; };
    const reveal = cs => { helped = true; cs.forEach(([r, c]) => { const el = inp(r, c); el.value = P.cells[r + ',' + c]; el.parentNode.classList.remove('xbad'); el.parentNode.classList.add('xrev'); }); finished(); };
    $('xword').onclick = () => { reveal(cellsOf(curWord())); if (!done) paint(); };
    $('xall').onclick = () => reveal(Object.keys(P.cells).map(k => k.split(',').map(Number)));
    $('xnew').onclick = crossword;
    paint();
    if (innerWidth > 700) inp(cur.r, cur.c).focus({ preventScroll: true });
  }

  window.ShelfGames = { open, _test: { crossWords: L => (C = C || window.Shelf.ctx(), crossWords(L || shelf())), makePuzzle } };
})();
