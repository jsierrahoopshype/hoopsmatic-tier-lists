// NBA Tier Lists (hoopsmatic.com/tier-lists/). One script for every page:
//   /tier-lists/                       the template list
//   /tier-lists/<slug>/                rank the template's players (S to D)
//   /tier-lists/<slug>/?l=<id>         one published list, with the share block
//   /tier-lists/<slug>/consensus/      the fans' consensus (10+ lists)
//   /tier-lists/make/                  make your own list (Stage 2)
//   /tier-lists/list/?l=<id>           one published custom list (or a ranking of one)
//   /tier-lists/list/?c=<id>           rank that custom list yourself
//   /tier-lists/list/?c=<id>&view=consensus   its consensus (10+ rankings)
// The API is the tier-lists server (hoopsmatic-worker/tier-lists-server),
// /tier-lists/api/*. Templates come from templates.json (scripts/build-templates.mjs).
(() => {
  'use strict';
  const BASE = '/tier-lists/';
  const API = BASE + 'api/';
  const SITE = 'https://hoopsmatic.com' + BASE;
  // NBA.com's 260x190 cutouts through hoopsmatic.com/img/nba-cdn/: the same
  // file, except that NBA.com's grey silhouette is a 404 there, so it takes
  // the no-photo path (the frame shows the name; a category row, no picture).
  const NBA = 'https://hoopsmatic.com/img/nba-cdn/260x190/';
  const TIERS = ['S', 'A', 'B', 'C', 'D'];
  // TIERS (Jorge, Nov 26, 2026): 2 to 10 per list, top to bottom, each renamed
  // up to 20 characters (the server filters the words). Colours follow the
  // order: the S to D colours as stops, sampled evenly (tier-lists-server
  // src/card.js tierColors is the same), so five tiers keep the usual five.
  const TIER_MIN = 2, TIER_MAX = 10, TIER_NAME_MAX = 20;
  const STOPS = ['#d12c2c', '#e07a10', '#c29a00', '#1d8a40', '#3b82f6'];
  function tierColors(k) {
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    return Array.from({ length: k }, (_, i) => {
      const f0 = k > 1 ? (i / (k - 1)) * (STOPS.length - 1) : 0, a = Math.floor(f0), f = f0 - a;
      const c0 = rgb(STOPS[a]), c1 = rgb(STOPS[Math.min(a + 1, STOPS.length - 1)]);
      return '#' + c0.map((v, j) => Math.round(v + (c1[j] - v) * f).toString(16).padStart(2, '0')).join('');
    });
  }
  const TIER_HEX = Object.fromEntries(TIERS.map((t, i) => [t, tierColors(5)[i]]));   // the consensus bands
  // POOL SIZE (Jorge, Nov 26, 2026): a template is ranked as its top 10, 25,
  // 50 or all (up to 100), by the order it was picked in (templates.json
  // row[5]); never a hand-picked subset. The server accepts only these.
  const SIZES = [10, 25, 50];
  const sizesOf = (n) => [...SIZES.filter((s) => s < n), n];
  // NAMES ON TILES (Jorge, Nov 26, 2026): last names; where two in the same
  // set share one, a first initial ("P. George", "K. George"); if that still
  // collides, the full name; namesakes keep the data's year tag. Teams show
  // their nickname, typed text as typed. tier-lists-server src/labels.js is the same.
  function tileLabels(ps) {
    const SUF = /\s+(Jr\.?|Sr\.?|II|III|IV)$/, YR = /\s*\(\d{4}\)$/;
    const parts = ps.map((p) => { const full = String(p.name).replace(YR, ''), w = full.replace(SUF, '').split(' '); return { p, full, first: w.length > 1 ? w[0] : '', last: w.length > 1 ? w.slice(1).join(' ') : full.replace(SUF, '') }; });
    const count = (key) => { const m = new Map(); for (const x of parts) if (!x.p.text && !x.p.logo) { const k = key(x); m.set(k, (m.get(k) || 0) + 1); } return m; };
    const init = (x) => (x.first ? x.first[0] + '. ' : '') + x.last;
    const byLast = count((x) => x.last), byInit = count(init), byFull = count((x) => x.full);
    for (const x of parts) {
      x.p.label = x.p.text ? x.p.name : x.p.logo ? String(x.p.name).split(' ').slice(-1)[0]
        : byLast.get(x.last) < 2 ? x.last : byInit.get(init(x)) < 2 ? init(x) : byFull.get(x.full) < 2 ? x.full : x.p.name;
    }
    return ps;
  }
  const NEED = 10;   // lists before a consensus is shown (the server says the same; was 25 until Nov 26, 2026)
  const $ = (id) => document.getElementById(id);
  const app = $('app');
  const page = document.body.dataset.page || 'home';
  const slug = document.body.dataset.slug || '';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  // A random id this browser keeps; the server stores only a keyed hash of it.
  function device() {
    let d = store.get('tl-device');
    if (typeof d !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(d)) {
      const b = crypto.getRandomValues(new Uint8Array(18));
      d = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      store.set('tl-device', d);
    }
    return d;
  }
  async function api(path, body) {
    const r = await fetch(API + path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let j = null;
    try { j = await r.json(); } catch (e) { /* not json */ }
    if (!r.ok) { const e = new Error((j && j.error) || 'http_' + r.status); e.status = r.status; throw e; }
    return j;
  }

  // ---------- data ----------
  let DATA = null;
  const P = (row) => ({ id: row[0], name: row[1], nba: row[2], link: row[3], team: row[4], rank: row[5] || 0 });
  // A custom list's item (server: {id, k: p|t|x, name, nba, logo, link}).
  const PC = (x) => ({ id: x.id, name: x.name, nba: x.nba || 0, link: x.link || '', team: x.k === 't' ? 'Team' : '', logo: x.k === 't' ? x.logo : '', text: x.k === 'x' });
  // Stage 2 (custom lists) is open before launch (testing) and from its own moment.
  let CONF = null;
  async function loadConfig() {
    if (CONF) return CONF;
    try { CONF = await (await fetch(BASE + 'config.json', { cache: 'no-cache' })).json(); } catch (e) { CONF = {}; }
    return CONF;
  }
  const customOpen = (c) => { const now = Date.now(), L = Date.parse(c && c.moment || ''), F = Date.parse(c && c.customFrom || ''); return (isFinite(L) && now < L) || (isFinite(F) && now >= F); };
  const LOGO = '/img/nba-headshots/teams/logos/current/svg/';
  // A report goes to us by email, with the list's link.
  function reportLink(url) {
    const p = el('p', 'report');
    const a = el('a', null, 'Report this list'); a.href = 'mailto:hoopsmatic@hoopsmatic.com?subject=' + encodeURIComponent('Report a tier list') + '&body=' + encodeURIComponent('This list should be looked at: ' + url);
    p.append('Something wrong or offensive here? ', a);
    return p;
  }
  async function loadTemplates() {
    if (DATA) return DATA;
    const r = await fetch(BASE + 'templates.json', { cache: 'no-cache' });
    DATA = await r.json();
    return DATA;
  }
  const templateOf = (s) => DATA.templates.find((t) => t.slug === s);

  // ---------- names and the headshot frame ----------
  const SUFFIX = /^(Jr\.?|Sr\.?|II|III|IV)$/;
  function splitName(full) {
    // The data tells namesakes apart with a year ("Larry Johnson (1969)"); it is never shown.
    const parts = String(full).replace(/\s*\(\d{4}\)$/, '').split(' ');
    let i = parts.length - 1;
    if (i > 0 && SUFFIX.test(parts[i])) i--;
    return [parts.slice(0, i).join(' '), parts.slice(i).join(' ')];
  }
  const lastName = (full) => splitName(full)[1];
  // The frame: NBA.com's cutout bottom-aligned on light grey; with no real
  // photo (or one that fails to load, NBA.com's silhouette included) the name
  // sits inside instead.
  function frame(p) {
    const box = el('span', 'ph');
    if (p.text) { box.classList.add('nophoto', 'text'); box.appendChild(el('span', 'ln', p.name)); return box; }
    if (p.logo) {
      const img = el('img'); img.alt = ''; img.decoding = 'async'; img.loading = 'lazy'; img.className = 'logo';
      img.src = LOGO + p.logo + '.svg'; img.onerror = () => { box.textContent = ''; box.classList.add('nophoto'); box.appendChild(el('span', 'ln', p.name)); };
      box.appendChild(img); return box;
    }
    const noPhoto = () => {
      box.textContent = ''; box.classList.add('nophoto');
      const [f, l] = splitName(p.name);
      if (f) box.appendChild(el('span', 'fn', f));
      box.appendChild(el('span', 'ln', l));
    };
    if (!p.nba) { noPhoto(); return box; }
    const img = el('img');
    img.alt = ''; img.decoding = 'async'; img.loading = 'lazy'; img.width = 260; img.height = 190;
    img.src = NBA + p.nba + '.png';
    img.onerror = noPhoto;
    box.appendChild(img);
    return box;
  }
  // A tile: a button while ranking, a link to the player's HoopsMatic page elsewhere.
  function tile(p, opts = {}) {
    const t = el(opts.link ? (p.link ? 'a' : 'span') : 'button', 'tile');
    if (opts.link) { if (p.link) t.href = p.link; t.title = p.name + (p.team ? ', ' + p.team : ''); }
    else { t.type = 'button'; t.dataset.id = p.id; t.setAttribute('aria-label', p.name + (p.team ? ', ' + p.team : '')); }
    t.appendChild(frame(p));
    // A long hyphenated name may break after its hyphen (Gilgeous-<wbr>Alexander).
    const nmText = p.label || (p.text ? p.name : p.logo ? p.name.split(' ').slice(-1)[0] : lastName(p.name));
    const nm = el('span', 'nm'); String(nmText).split('-').forEach((part, i, arr) => { nm.append(part + (i < arr.length - 1 ? '-' : '')); if (i < arr.length - 1) nm.appendChild(document.createElement('wbr')); });
    t.appendChild(nm);
    if (opts.avg != null) t.appendChild(el('span', 'avg', String(Math.round(opts.avg))));
    return t;
  }
  function tabs(active, s) {
    const nav = el('nav', 'tabs'); nav.setAttribute('aria-label', 'Tier list views');
    const add = (key, text, href) => { const a = el('a', key === active ? 'on' : '', text); a.href = href; nav.appendChild(a); };
    const c = /^c:/.test(s) ? s.slice(2) : null;
    add('rank', c ? 'Rank it yourself' : 'Your list', c ? BASE + 'list/?c=' + c : BASE + s + '/');
    add('consensus', "Fans' consensus", c ? BASE + 'list/?c=' + c + '&view=consensus' : BASE + s + '/consensus/');
    add('all', 'All tier lists', BASE);
    return nav;
  }
  // Where a list lives: a template's page, or the custom list page.
  const listHref = (slug, id) => (/^c:/.test(slug) ? BASE + 'list/?l=' : BASE + slug + '/?l=') + encodeURIComponent(id);
  // The board: names = the tiers top to bottom; keys = what a zone is
  // called in data-tier (the names themselves when omitted).
  function board(cls, names = TIERS, keys = names) {
    const long = Math.max(...names.map((n) => String(n).length));
    const b = el('div', 'board' + (cls ? ' ' + cls : '') + (long > 2 ? ' named' : ''));
    const zones = {}, colors = tierColors(names.length);
    names.forEach((n, i) => {
      const row = el('div', 'tier'); row.dataset.tier = keys[i];
      const l = el('div', 'lbl', n); l.style.background = colors[i];
      const d = el('div', 'drop'); d.dataset.tier = keys[i];
      row.append(l, d); b.appendChild(row); zones[keys[i]] = d;
    });
    return { b, zones };
  }
  const fmtDate = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  // ================= the homepage =================
  // HOMEPAGE (Jorge, Nov 26, 2026). A debate fans really argue about leads:
  // on every load the hero and three featured cards are drawn at random from
  // this week's set of the curated debates (weeklySet below) (public/hero.json, from rules/hero.json), no repeats
  // on one page, the hero never the one this browser saw last, in-season
  // debates weighted up. The hero: the question big, the player's headshot
  // on light grey, the board's tiers as buttons (a tap places him, saves the
  // draft, opens the board). With a draft on that board: "Resume your list"
  // (or "Publish your list" when every shown player is placed), never
  // overwritten. Then the catalog by group, one picture per row. Flat colours.
  const draftOf = (slug) => { const d = store.get('tl-rank-' + slug); return d && d.place && Object.keys(d.place).length ? d : null; };
  const tiersFor = (T) => (Array.isArray(T.tiers) && T.tiers.length >= TIER_MIN ? T.tiers : TIERS);
  const QUICK = 10;
  function drawDebates(list, n, weight, avoid) {
    const month = new Date().getMonth() + 1, pool = list.slice(), out = [];
    const w = (x) => (x.months && x.months.includes(month) ? weight : 1);
    while (out.length < n && pool.length) {
      const cand = out.length === 0 && pool.length > 1 ? pool.filter((x) => x.id !== avoid) : pool;
      let r = Math.random() * cand.reduce((a, x) => a + w(x), 0), pick = cand[cand.length - 1];
      for (const x of cand) { r -= w(x); if (r <= 0) { pick = x; break; } }
      out.push(pick); pool.splice(pool.indexOf(pick), 1);
    }
    return out;
  }
  // WEEKLY FEATURED SET (Stage B, Jorge, Nov 26, 2026): each week (Monday to
  // Sunday, Madrid time) `weekly.size` debates are this week's set, the same
  // for everyone: weekly.override["<that Monday>"] when set by hand, else a
  // draw seeded by the week (in-season debates weighted up). The hero and the
  // three cards are drawn from it on every load (from the rest if it runs short).
  function weekOf(d = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(d).map((x) => [x.type, x.value]));
    const back = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday);
    return new Date(Date.UTC(+p.year, +p.month - 1, +p.day) - back * 86400000).toISOString().slice(0, 10);
  }
  function hash32(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function weeklySet(list, W, weight, d = new Date()) {
    const size = (W && W.size) || 0;
    if (!size || list.length <= size) return list;
    const wk = weekOf(d), hand = W.override && Array.isArray(W.override[wk]) ? W.override[wk] : null;
    if (hand) { const set = list.filter((x) => hand.includes(x.id)); if (set.length) return set; }
    const month = new Date(wk + 'T12:00:00Z').getUTCMonth() + 1;
    // A weighted draw without repeats, the same for every visitor that week:
    // each debate's key is u^(1/w), u from the week and its id; the biggest keys win.
    const key = (x) => Math.pow((hash32(wk + '|' + x.id) + 1) / 4294967297, 1 / (x.months && x.months.includes(month) ? weight : 1));
    return list.slice().sort((a, b) => key(b) - key(a) || a.id.localeCompare(b.id)).slice(0, size);
  }
  function resumeText(T, d) {
    const size = d.size || QUICK, placed = Object.keys(d.place).length;
    const shown = new Set(T.players.slice().sort((a, b) => a[5] - b[5]).slice(0, size).map((r) => r[0]));
    for (const id of Object.keys(d.place)) shown.add(id);
    return placed >= shown.size ? 'Publish your list' : `Resume your list (${placed} of ${shown.size} placed)`;
  }
  async function home() {
    await loadTemplates();
    let H = {};
    try { H = await (await fetch(BASE + 'hero.json', { cache: 'no-cache' })).json(); } catch (e) { /* the catalog still shows */ }
    app.textContent = '';
    let C = {};
    try { C = await api('counts'); } catch (e) { /* counts are a nicety */ }
    const counts = C.counts || {};
    const usable = (H.debates || []).filter((x) => { const T = templateOf(x.board); return T && T.players.some((r) => r[0] === x.player); });
    const week = weeklySet(usable, H.weekly, H.inSeasonWeight || 3);
    let picks = drawDebates(week, 4, H.inSeasonWeight || 3, store.get('tl-last-hero'));
    if (picks.length < 4) picks = picks.concat(drawDebates(usable.filter((x) => !picks.includes(x)), 4 - picks.length, H.inSeasonWeight || 3));
    const [hero, ...feat] = picks;
    if (hero) {
      store.set('tl-last-hero', hero.id);
      const T = templateOf(hero.board), p = P(T.players.find((r) => r[0] === hero.player));
      const sec = el('section', 'hero');
      const pic = el('a', 'hero-pic'); pic.href = p.link; pic.appendChild(frame(p)); pic.appendChild(el('span', 'hero-name', p.name));
      const body = el('div', 'hero-body');
      body.appendChild(el('p', 'hero-board', T.title));
      body.appendChild(el('h1', 'hero-q', hero.question));
      const d = draftOf(T.slug);
      if (d) {
        body.appendChild(el('p', 'subtitle', `You have this board in progress.`));
        const a = el('a', 'btn big', resumeText(T, d)); a.href = BASE + T.slug + '/'; body.appendChild(a);
      } else {
        body.appendChild(el('p', 'subtitle', `Pick his tier. The board opens with him in place.`));
        const row = el('div', 'hero-choices');
        const names = tiersFor(T), colors = tierColors(names.length);
        names.forEach((n, i) => {
          const b = el('button', 'choice', n); b.type = 'button'; b.style.setProperty('--c', colors[i]);
          b.addEventListener('click', () => {
            if (!draftOf(T.slug)) store.set('tl-rank-' + T.slug, { size: QUICK, tiers: names.map((x) => ({ name: x })), place: { [p.id]: i }, from: 'hero' });
            // The count of drafts started from the hero (a total per board and day, nothing else).
            try { fetch(API + 'event', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'hero', slug: T.slug }) }); } catch (e) { /* a count is a nicety */ }
            location.href = BASE + T.slug + '/';
          });
          row.appendChild(b);
        });
        body.appendChild(row);
      }
      sec.append(pic, body); app.appendChild(sec);
    } else app.appendChild(el('h1', null, 'NBA Tier Lists'));
    if (customOpen(await loadConfig())) {
      const mk = el('div', 'make-row');
      mk.append('Have your own debate? ');
      const a = el('a', 'btn ghost small', 'Create your own'); a.href = BASE + 'make/'; mk.appendChild(a);
      app.appendChild(mk);
    }
    // Three more debates, each card in its own flat colour (team boards in the team's).
    if (feat.length) {
      const fs = el('section', 'featured');
      const FLAT = ['#1f2a5a', '#3b2416', '#13403a'];
      feat.forEach((x, k) => {
        const T = templateOf(x.board), p = P(T.players.find((r) => r[0] === x.player));
        const c = el('article', 'feat'); c.style.setProperty('--bg', T.color || FLAT[k % FLAT.length]);
        const fr = el('a', 'feat-pic'); fr.href = p.link; fr.appendChild(frame(p)); c.appendChild(fr);
        const w = el('div', 'feat-body');
        w.appendChild(el('p', 'feat-board', T.title));
        w.appendChild(el('h2', null, x.question));
        const n = counts[T.slug] || 0;
        w.appendChild(el('p', 'feat-meta', `${Math.min(QUICK, T.players.length)} players` + (n ? ` · ${n} ${n === 1 ? 'list' : 'lists'}` : '')));
        const d = draftOf(T.slug);
        const a = el('a', 'btn', d ? resumeText(T, d) : T.cta || 'Rank them'); a.href = BASE + T.slug + '/'; w.appendChild(a);
        c.appendChild(w); fs.appendChild(c);
      });
      app.appendChild(fs);
    }
    // The consensus leader of every board with 10+ lists (for its row's picture).
    const leaders = {};
    await Promise.all((C.ready || []).map(async (s) => { try { const x = await api('consensus/' + s); if (x.players && x.players[0]) leaders[s] = x.players[0].id; } catch (e) { /* the pick order stands in */ } }));
    const order = H.groups && H.groups.length ? H.groups : [...new Set(DATA.templates.map((t) => t.group))];
    for (const g of order) {
      const list = DATA.templates.filter((t) => t.group === g);
      if (!list.length) continue;
      const sec = el('section', 'group');
      sec.appendChild(el('h2', null, g));
      const rows = el('div', 'catalog');
      for (const t of list) {
        const r = el('div', 'cat-row');
        // One picture at the start: a team's logo; a draft class's No. 1 pick;
        // otherwise the consensus leader (pick order until 10 lists). No photo, no picture.
        const pic = el('span', 'cat-pic');
        if (t.logo) { const im = el('img'); im.alt = ''; im.loading = 'lazy'; im.decoding = 'async'; im.src = LOGO + t.logo + '.svg'; im.onerror = () => pic.remove(); pic.classList.add('logo'); pic.appendChild(im); }
        else {
          const id = t.no1 || leaders[t.slug] || t.players.slice().sort((a, b) => a[5] - b[5])[0][0];
          const row = t.players.find((x) => x[0] === id);
          if (row && row[2]) { const im = el('img'); im.alt = ''; im.loading = 'lazy'; im.decoding = 'async'; im.width = 260; im.height = 190; im.src = NBA + row[2] + '.png'; im.onerror = () => pic.remove(); pic.appendChild(im); }
        }
        if (pic.firstChild) r.appendChild(pic);
        const h = el('a', 'cat-title', t.title); h.href = BASE + t.slug + '/';
        const n = counts[t.slug] || 0;
        const meta = el('span', 'cat-meta', `${Math.min(QUICK, t.players.length)} players` + (n ? ` · ${n} ${n === 1 ? 'list' : 'lists'}` : ''));
        const d = draftOf(t.slug);
        const go = el('a', 'cat-go', d ? (resumeText(t, d) === 'Publish your list' ? 'Publish' : 'Resume') : t.cta || 'Rank them'); go.href = BASE + t.slug + '/';
        const cs = el('a', 'cat-cons', 'Consensus'); cs.href = BASE + t.slug + '/consensus/';
        const left = el('div', 'cat-left'); left.append(h, meta);
        const right = el('div', 'cat-links'); right.append(go, cs);
        r.append(left, right); rows.appendChild(r);
      }
      sec.appendChild(rows); app.appendChild(sec);
    }
  }

  // ================= ranking =================
  // T: a template ({slug, title, blurb, tiers?, players: rows}) or a custom
  // list ({slug: 'c:<id>', title, blurb, items: [P]}); T.make: a brand-new
  // list (its items go to the server with the ranking, POST custom).
  // QUICK BOARDS (Jorge, Nov 26, 2026): a template opens at its top 10 (the
  // order it was picked in), with "Add more players" (25, 50, All). A player
  // placed stays placed and in his tier when the view gets smaller. Publish
  // from 5 placed (or the whole pool, if smaller); unplaced players do not count.
  // Everything autosaves (placements, tiers, size) in this browser.
  // CHALLENGE (Stage B): opt.challenge = a published list: the same players
  // and the same tiers, a fresh draft of its own (tl-ch-<id>), published with
  // via "challenge"; the new list's page then shows the differences.
  function rank(T, opt = {}) {
    const CH = opt.challenge || null;
    const chTiers = CH ? tiersOf(CH.tiers) : null;
    const chIds = CH ? new Set(chTiers.flatMap((x) => x.ids)) : null;
    const all = (T.items || T.players.map(P)).filter((p) => !chIds || chIds.has(p.id));
    const byAll = new Map(all.map((p) => [p.id, p]));
    const order = T.items ? all : all.slice().sort((a, b) => (a.rank || 1e6) - (b.rank || 1e6));
    const sizes = T.items || CH ? [all.length] : sizesOf(all.length);
    const KEY = CH ? 'tl-ch-' + CH.id : 'tl-rank-' + T.slug;
    const saved = store.get(KEY) || {};
    let size = sizes.includes(saved.size) ? saved.size : sizes[0];
    const need = Math.min(5, all.length);
    let uid = 0;
    const mk = (name) => ({ key: 't' + (++uid), name });
    const preset = CH ? chTiers.map((x) => x.name) : tiersFor(T);
    let tiers = Array.isArray(saved.tiers) && saved.tiers.length >= TIER_MIN && saved.tiers.length <= TIER_MAX
      ? saved.tiers.map((x) => mk(String(x.name || '').slice(0, TIER_NAME_MAX))) : preset.map(mk);
    // Saved placements: by tier position (old saves by S to D letter).
    let place = {};
    for (const [id, v] of Object.entries(saved.place || {})) {
      const i = typeof v === 'number' ? v : TIERS.indexOf(v);
      if (byAll.has(id) && tiers[i]) place[id] = tiers[i].key;
    }
    // Shown: the top N, plus anyone placed from a bigger view earlier.
    let players = [], byId = new Map();
    function setView() {
      const keep = new Set(order.slice(0, size).map((p) => p.id));
      for (const id of Object.keys(place)) keep.add(id);
      players = tileLabels(all.filter((p) => keep.has(p.id)));
      byId = new Map(players.map((p) => [p.id, p]));
    }
    setView();
    let sel = null;

    app.textContent = '';
    if (!T.make) app.appendChild(tabs(CH ? '' : 'rank', T.slug));
    app.appendChild(el('h1', null, CH ? `Challenge: ${T.title}` : T.title));
    const sub = el('p', 'subtitle', CH ? `The same ${all.length} ${T.items ? 'items' : 'players'} and the same tiers as ${CH.name ? CH.name + "'s" : 'this fan\'s'} list. Rank them your way, publish, and see where you differ. ` : (T.blurb ? T.blurb + ' ' : ''));
    sub.appendChild(el('span', null, matchMedia('(pointer: coarse)').matches ? 'Tap a player, then tap his tier.' : 'Drag players into tiers, or click a player and then a tier.'));
    app.appendChild(sub);
    // RECURRING BOARDS (Stage B): the MVP and Rookie races change through the
    // season. With a list published here before, offer to start from it (its
    // tiers and placements, replacing the draft; players since dropped from
    // the pool are left out).
    if (T.recurring && !CH) {
      const prev = history().filter((h) => h.slug === T.slug).pop();
      if (prev) {
        const row = el('p', 'reopen');
        row.append(`Your last list here is from ${fmtDate(prev.at)}. `);
        const bt = el('button', 'linkbtn', Object.keys(place).length ? 'Start from it (replaces what you have placed now)' : 'Start from it'); bt.type = 'button';
        bt.addEventListener('click', async () => {
          bt.disabled = true;
          try {
            const L = await api('list/' + prev.id); const ts = tiersOf(L.tiers);
            tiers = ts.map((x) => mk(String(x.name).slice(0, TIER_NAME_MAX))); place = {};
            ts.forEach((x, i) => { for (const id of x.ids) if (byAll.has(id)) place[id] = tiers[i].key; });
            setView(); save(); drawTiers(); render(); row.remove();
          } catch (e) { row.textContent = "That list couldn't load. It may have been removed."; }
        });
        row.appendChild(bt); app.appendChild(row);
      }
    }
    // STATS PANEL (Stage B): MVP and Rookie races, franchise boards (public/stats/<slug>.json, our data only).
    let STATS = null, statsOpen = false;
    if (T.stats && !T.items) fetch(BASE + 'stats/' + T.slug + '.json').then((r) => (r.ok ? r.json() : null)).then((j) => { STATS = j; if (sel) render(); }).catch(() => {});
    const boardHost = el('div'); app.appendChild(boardHost);
    let b = null, zones = {};
    // Tiers: behind "Edit tiers". Rename any, add or remove (2 to 10).
    const editBtn = el('button', 'linkbtn edit-tiers', 'Edit tiers'); editBtn.type = 'button'; editBtn.setAttribute('aria-expanded', 'false');
    app.appendChild(editBtn);
    const tsec = el('section', 'section tiers-edit hide');
    const th = el('div', 'section-head'); th.appendChild(el('h2', null, 'Tiers'));
    const tcount = el('span', 'count'); th.appendChild(tcount); tsec.appendChild(th);
    const tlist = el('div', 'tier-names'); tsec.appendChild(tlist);
    const tadd = el('button', 'btn ghost small', 'Add a tier'); tadd.type = 'button';
    const tdef = el('button', 'linkbtn', preset === TIERS ? 'Back to S to D' : 'Back to the board\'s tiers'); tdef.type = 'button';
    const trow = el('div', 'tools'); trow.append(tadd, tdef); tsec.appendChild(trow);
    app.appendChild(tsec);
    editBtn.addEventListener('click', () => { const open = tsec.classList.toggle('hide') === false; editBtn.setAttribute('aria-expanded', String(open)); editBtn.textContent = open ? 'Done editing tiers' : 'Edit tiers'; });
    const sec = el('section', 'section');
    const head = el('div', 'section-head'); head.appendChild(el('h2', null, T.items ? 'Items' : 'Players'));
    const count = el('span', 'count'); head.appendChild(count); sec.appendChild(head);
    const pool = el('div', 'pool'); pool.dataset.tier = ''; sec.appendChild(pool);
    // Add more players: 25, 50, All (the top N by the pool's own order).
    const more = el('div', 'add-more'); const szBtn = {};
    if (sizes.length > 1) {
      more.appendChild(el('span', 'add-label', 'Add more players:'));
      for (const n of sizes.slice(1)) {
        const bt = el('button', 'btn ghost small', n === all.length ? `All ${n}` : `Top ${n}`); bt.type = 'button'; szBtn[n] = bt;
        bt.addEventListener('click', () => { size = n; setView(); sel = null; save(); render(); });
        more.appendChild(bt);
      }
      const back = el('button', 'linkbtn', 'Back to the top 10'); back.type = 'button'; szBtn[sizes[0]] = back;
      back.addEventListener('click', () => { size = sizes[0]; setView(); sel = null; save(); render(); });
      more.appendChild(back);
      sec.appendChild(more);
    }
    app.appendChild(sec);

    const form = el('form', 'publish'); form.autocomplete = 'off';
    const lab = el('label', 'vh', 'Your name (optional)'); lab.htmlFor = 'tl-name';
    const name = el('input'); name.id = 'tl-name'; name.maxLength = 24; name.placeholder = 'Your name (optional)';
    name.value = store.get('tl-name') || '';
    const pub = el('button', 'btn', 'Publish'); pub.type = 'submit';
    form.append(lab, name, pub); app.appendChild(form);
    const note = el('p', 'note'); note.setAttribute('aria-live', 'polite'); app.appendChild(note);
    const tools = el('div', 'tools');
    const reset = el('button', 'linkbtn', 'Start over'); reset.type = 'button';
    const cons = el('a', null, T.make ? 'Change the items' : "See the fans' consensus"); cons.href = T.make ? BASE + 'make/' : /^c:/.test(T.slug) ? BASE + 'list/?c=' + T.slug.slice(2) + '&view=consensus' : BASE + T.slug + '/consensus/'; cons.style.fontSize = '.8rem';
    tools.append(reset, cons); app.appendChild(tools);
    // The placement bar: the last thing in the page, stuck to the bottom of
    // the screen while a player is picked, with one button per tier, so a
    // player at the bottom of the pool is placed without scrolling up.
    const selbar = el('div', 'selbar hide'); selbar.setAttribute('aria-live', 'polite'); selbar.setAttribute('role', 'group'); selbar.setAttribute('aria-label', 'Place the picked player');
    app.appendChild(selbar);

    const save = () => store.set(KEY, { size, tiers: tiers.map((x) => ({ name: x.name })), place: Object.fromEntries(Object.entries(place).map(([id, k]) => [id, tiers.findIndex((x) => x.key === k)]).filter(([, i]) => i >= 0)), ...(saved.from ? { from: saved.from } : {}) });
    function drawTiers() {
      const built = board('edit', tiers.map((x) => x.name || ' '), tiers.map((x) => x.key));
      boardHost.textContent = ''; boardHost.appendChild(built.b); b = built.b; zones = built.zones;
      tlist.textContent = '';
      const colors = tierColors(tiers.length);
      tiers.forEach((x, i) => {
        const row = el('div', 'tier-name');
        const sw = el('span', 'sw'); sw.style.background = colors[i]; row.appendChild(sw);
        const inp = el('input', 'field'); inp.maxLength = TIER_NAME_MAX; inp.value = x.name; inp.setAttribute('aria-label', `Tier ${i + 1} name`);
        inp.addEventListener('input', () => { x.name = inp.value.slice(0, TIER_NAME_MAX); const l = b.querySelector(`.tier[data-tier="${x.key}"] .lbl`); if (l) l.textContent = x.name || ' '; b.classList.toggle('named', tiers.some((y) => y.name.length > 2)); note.classList.remove('err'); save(); render(); });
        row.appendChild(inp);
        const rm = el('button', 'linkbtn', 'Remove'); rm.type = 'button'; rm.disabled = tiers.length <= TIER_MIN; rm.setAttribute('aria-label', `Remove tier ${x.name || i + 1}`);
        rm.addEventListener('click', () => {
          for (const [id, k] of Object.entries(place)) if (k === x.key) delete place[id];
          tiers = tiers.filter((y) => y !== x); setView(); save(); drawTiers(); render();
        });
        row.appendChild(rm); tlist.appendChild(row);
      });
      tcount.textContent = `${tiers.length} of ${TIER_MAX} (at least ${TIER_MIN})`;
      tadd.disabled = tiers.length >= TIER_MAX;
    }
    tadd.addEventListener('click', () => { if (tiers.length >= TIER_MAX) return; const used = new Set(tiers.map((x) => x.name)); const next = 'SABCDEFGHIJKLMNOPQRTUVWXYZ'.split('').find((c) => !used.has(c)) || String(tiers.length + 1); tiers.push(mk(next)); save(); drawTiers(); render(); });
    tdef.addEventListener('click', () => { const old = tiers; tiers = preset.map(mk); for (const [id, k] of Object.entries(place)) { const i = old.findIndex((x) => x.key === k); if (tiers[i]) place[id] = tiers[i].key; else delete place[id]; } setView(); save(); drawTiers(); render(); });
    function render(focusBar) {
      for (const x of tiers) {
        const z = zones[x.key]; if (!z) continue; z.textContent = '';
        for (const p of players) if (place[p.id] === x.key) z.appendChild(tile(p));
      }
      pool.textContent = '';
      for (const p of players) if (!place[p.id]) pool.appendChild(tile(p));
      for (const n of Object.keys(szBtn)) szBtn[n].classList.toggle('hide', +n === size || (+n < size && +n !== sizes[0]) || (+n === sizes[0] && size === sizes[0]));
      const placed = Object.keys(place).length, left = players.filter((p) => !place[p.id]).length;
      if (!left) pool.appendChild(el('span', 'done', sizes.length > 1 && size < all.length ? 'All shown players are placed. Add more, or publish.' : 'Every player is placed.'));
      count.textContent = `${placed} placed · ${left} to go`;
      const badName = tiers.some((x) => !x.name.trim());
      pub.disabled = placed < need || badName;
      if (!note.classList.contains('err')) note.textContent = badName ? 'Give every tier a name.' : placed < need ? `Place at least ${need} to publish (${placed} so far). Players you leave out don't count.` : 'Ready to publish. Players you leave out don\'t count. Your list gets its own link and a share image.';
      for (const x of app.querySelectorAll('.tile')) x.classList.toggle('sel', x.dataset.id === sel);
      if (b) b.classList.toggle('armed', !!sel);
      selbar.classList.toggle('hide', !sel); selbar.textContent = '';
      const p = sel && byId.get(sel);
      if (p) {
        const top = el('div', 'sel-who');
        top.appendChild(frame(p));
        const w = el('div', 'who');
        const a = el(p.link ? 'a' : 'b', null, splitName(p.name).filter(Boolean).join(' ')); if (p.link) a.href = p.link; w.appendChild(a);
        w.appendChild(el('small', null, p.team));
        top.appendChild(w);
        const x = el('button', 'linkbtn', place[p.id] ? 'Unplace' : 'Cancel'); x.type = 'button';
        x.addEventListener('click', () => { if (place[p.id]) move(p.id, ''); else { const id = sel; sel = null; render(); app.querySelector(`.tile[data-id="${id}"]`)?.focus(); } });
        top.appendChild(x);
        selbar.appendChild(top);
        const st = STATS && STATS.players && STATS.players[p.id];
        if (st) {
          const tg = el('button', 'linkbtn stats-toggle', statsOpen ? 'Hide stats' : 'Stats'); tg.type = 'button'; tg.setAttribute('aria-expanded', String(statsOpen));
          tg.addEventListener('click', () => { statsOpen = !statsOpen; render(); selbar.querySelector('.stats-toggle')?.focus(); });
          top.insertBefore(tg, x);
          if (statsOpen) selbar.appendChild(statsPanel(st, STATS));
        }
        const btns = el('div', 'sel-tiers');
        const colors = tierColors(tiers.length);
        tiers.forEach((tr, i) => {
          const bt = el('button', 'tier-btn' + (place[p.id] === tr.key ? ' on' : ''), tr.name || String(i + 1)); bt.type = 'button';
          bt.style.setProperty('--c', colors[i]); bt.setAttribute('aria-label', `Put ${p.name} in ${tr.name || 'tier ' + (i + 1)}`);
          bt.addEventListener('click', () => { const id = sel; move(id, tr.key); app.querySelector(`.tile[data-id="${id}"]`)?.focus(); });
          btns.appendChild(bt);
        });
        selbar.appendChild(btns);
        if (focusBar) btns.firstChild?.focus();
      }
    }
    function move(id, k) {
      if (k) place[id] = k; else delete place[id];
      sel = null; note.classList.remove('err'); setView(); save(); render();
    }
    // Tap (or click, or Enter) a tile to pick it; then a tier button in the
    // bar, a tier row, or (desktop) a drag. From the keyboard the focus goes
    // straight to the bar's first tier button.
    app.addEventListener('click', (e) => {
      if (dragged) return;
      const tl = e.target.closest('button.tile');
      if (tl) { sel = sel === tl.dataset.id ? null : tl.dataset.id; render(e.detail === 0 && !!sel); return; }
      if (!sel || e.target.closest('.selbar')) return;
      const z = e.target.closest('.tier, .pool');
      if (z && app.contains(z)) move(sel, z.dataset.tier || '');
    });
    // Keyboard: with a player picked, a tier's one-letter name or its number
    // (1 to 9, 0 for the tenth) places him; Backspace unplaces; Escape cancels.
    document.addEventListener('keydown', (e) => {
      if (!sel || e.target === name || (e.target && e.target.tagName === 'INPUT')) return;
      const k = e.key.toUpperCase();
      const byName = tiers.find((x) => x.name.toUpperCase() === k);
      const byNum = /^[0-9]$/.test(k) ? tiers[(+k + 9) % 10] : null;
      const to = byName || byNum;
      if (to) { e.preventDefault(); const id = sel; move(id, to.key); app.querySelector(`.tile[data-id="${id}"]`)?.focus(); }
      else if (e.key === 'Backspace') { e.preventDefault(); move(sel, ''); }
      else if (e.key === 'Escape') { const id = sel; sel = null; render(); app.querySelector(`.tile[data-id="${id}"]`)?.focus(); }
    });
    // Drag with a mouse or pen (desktop). Touch stays tap-to-place, so a
    // finger on a tile still scrolls the page.
    let start = null, dragged = false, ghost = null;
    app.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      const tl = e.target.closest('button.tile'); if (!tl) return;
      start = { x: e.clientX, y: e.clientY, tl, id: tl.dataset.id }; dragged = false;
    });
    const zoneAt = (x, y) => { const z = document.elementFromPoint(x, y)?.closest('.tier, .pool'); return z && app.contains(z) ? z : null; };
    document.addEventListener('pointermove', (e) => {
      if (!start) return;
      if (!dragged && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
      if (!dragged) { dragged = true; ghost = start.tl.cloneNode(true); ghost.className = 'tile drag-img'; document.body.appendChild(ghost); start.tl.classList.add('ghost'); }
      ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
      for (const x of app.querySelectorAll('.target')) x.classList.remove('target');
      zoneAt(e.clientX, e.clientY)?.classList.add('target');
    });
    document.addEventListener('pointerup', (e) => {
      if (!start) return;
      if (dragged) {
        ghost.remove(); for (const x of app.querySelectorAll('.target')) x.classList.remove('target');
        const z = zoneAt(e.clientX, e.clientY);
        if (z) move(start.id, z.dataset.tier || ''); else render();
        setTimeout(() => { dragged = false; }, 0);
      }
      start = null;
    });
    reset.addEventListener('click', () => { place = {}; sel = null; setView(); save(); render(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const placedIds = Object.keys(place);
      if (placedIds.length < need || tiers.some((x) => !x.name.trim())) return;
      // Only what was placed, in the pool's own order inside each tier.
      const out = tiers.map((x) => ({ name: x.name.trim(), ids: all.filter((p) => place[p.id] === x.key).map((p) => p.id) }));
      pub.disabled = true; note.classList.remove('err'); note.textContent = 'Publishing...';
      try {
        const r = T.make ? await api('custom', { device: device(), title: T.title, name: name.value.trim() || null, items: T.make, tiers: out, ...(T.remix ? { via: 'remix', from: T.remix } : {}) })
          : await api('publish', { device: device(), slug: T.slug, name: name.value.trim() || null, tiers: out, ...(CH ? { via: 'challenge' } : saved.from === 'hero' ? { via: 'hero' } : {}) });
        if (T.make) { store.set(T.draftKey || 'tl-make', null); if (T.idea) store.set('tl-ideas-used', [...usedIdeas(), T.idea].slice(-200)); }
        if (CH) { store.set(KEY, null); const m = store.get('tl-challenged') || {}; m[r.id] = CH.id; store.set('tl-challenged', Object.fromEntries(Object.entries(m).slice(-50))); }
        // This browser's lists by board (the recurring boards' "Start from it" and "Who moved").
        store.set('tl-history', [...history(), { id: r.id, slug: T.make ? 'c:' + r.cid : T.slug, at: Date.now() }].slice(-100));
        store.set('tl-name', name.value.trim());
        // Lists published from this browser: their page says "your list".
        store.set('tl-mine', [...(store.get('tl-mine') || []), r.id].slice(-50));
        // From launch the server seals a badge receipt; the list's own page
        // hands it to the badges (HMGames.badgeResult) once, then forgets it.
        if (typeof r.badge === 'string') store.set('tl-badge', { id: r.id, receipt: r.badge });
        location.href = listHref(T.make ? 'c:' : T.slug, r.id);
      } catch (x) {
        const m = { bad_name: "That name can't be used. Try another, or leave it blank.", too_many: 'Too many lists from here today. Try again tomorrow.', bad_tiers: 'Something is off with this list. Reload the page and try again.',
          too_few: `Place at least ${need} to publish.`, bad_tier_name: "One of the tier names can't be used. Change it and try again.",
          bad_title_word: "That title can't be used. Change it and try again.", bad_item_word: "One of the typed items can't be used. Change it and try again.", bad_items: 'Something is off with the items. Go back and check them.', not_yet: 'Making your own list is not open yet.' };
        note.classList.add('err'); note.textContent = m[x.message] || "Couldn't publish right now. Try again in a minute.";
        pub.disabled = false;
      }
    });
    drawTiers();
    render();
  }

  // ================= Stage B helpers =================
  // A list's tiers as [{name, ids}], top first (old lists: S to D).
  const tiersOf = (t) => (Array.isArray(t) ? t.map((x) => ({ name: String(x.name), ids: Array.isArray(x.ids) ? x.ids : [] })) : TIERS.map((n) => ({ name: n, ids: (t && t[n]) || [] })));
  const history = () => (Array.isArray(store.get('tl-history')) ? store.get('tl-history') : []);
  // A placement's score: the top tier 100, the bottom 0 (the consensus scale).
  const scoreAt = (i, k) => (k > 1 ? (100 * (k - 1 - i)) / (k - 1) : 100);
  function nameChip(p, cls) {
    const a = el(p.link ? 'a' : 'span', 'nchip' + (cls ? ' ' + cls : ''), p.name); if (p.link) a.href = p.link; return a;
  }
  // The stats panel for one player (inside the placement bar; scope labelled).
  function statsPanel(st, S) {
    const box = el('div', 'stats-panel');
    const n = (v, lab) => (v == null ? null : `${Number(v).toFixed(1)} ${lab}`);
    const pc = (v, lab) => (v == null ? null : `${Number(v).toFixed(1)}% ${lab}`);
    const parts = S.kind === 'season'
      ? [`${st.gp} ${st.gp === 1 ? 'game' : 'games'}`, n(st.pts, 'pts'), n(st.reb, 'reb'), n(st.ast, 'ast'), n(st.stl, 'stl'), n(st.blk, 'blk'), pc(st.fg, 'FG'), pc(st.tp, '3P')]
      : [st.yrs, `${st.seasons} ${st.seasons === 1 ? 'season' : 'seasons'}`, `${st.gp} games`, n(st.pts, 'pts'), n(st.reb, 'reb'), n(st.ast, 'ast'), pc(st.fg, 'FG'), pc(st.tp, '3P')];
    box.appendChild(el('p', 'stats-line', parts.filter(Boolean).join(' · ')));
    if (S.kind === 'season' && st.team) box.appendChild(el('p', 'stats-line', st.rec ? `${st.team}: ${st.rec}` : st.team));
    if (S.kind === 'team') box.appendChild(el('p', 'stats-line', st.honors && st.honors.length ? st.honors.join(' · ') : 'No major honors with this team.'));
    box.appendChild(el('p', 'stats-scope', S.scope));
    return box;
  }
  // BY THE NUMBERS (Stage B, Jorge, Nov 26, 2026): the players of a list in
  // the order the pool was picked (its data order), cut into the list's own
  // tiers, the same number in each. id -> tier index.
  function numbersSplit(T, tiers) {
    const rank = new Map(T.players.map((r) => [r[0], r[5] || 1e6]));
    const ids = tiers.flatMap((x) => x.ids).filter((id) => rank.has(id)).sort((a, b) => rank.get(a) - rank.get(b));
    const out = new Map(); let at = 0;
    tiers.forEach((x, i) => { const n = x.ids.filter((id) => rank.has(id)).length; for (const id of ids.slice(at, at + n)) out.set(id, i); at += n; });
    return { order: ids, at: out };
  }
  // One or two sentences on the closest calls, worded by the list's id.
  function closestCalls(T, tiers, split, byId, seed, mine) {
    const h = hash32(seed || T.slug), out = [];
    const nm = (id) => { const p = byId.get(id); return p ? p.name : id; };
    // The top tier's line: the last player in, by the numbers, and the first one out.
    const n0 = tiers[0].ids.filter((id) => split.at.has(id)).length;
    const a = split.order[n0 - 1], b = split.order[n0];
    if (a && b && tiers.length > 1) {
      const t0 = tiers[0].name;
      out.push([
        `By the numbers, ${nm(a)} is the last one into ${t0} and ${nm(b)} the first one left out.`,
        `The closest call at the top: ${nm(a)} edges ${nm(b)} for the last ${t0} spot.`,
        `${nm(b)} sits one spot behind ${nm(a)}, right at the edge of ${t0}.`,
      ][h % 3]);
    }
    if (mine) {
      let best = null;
      tiers.forEach((x, i) => { for (const id of x.ids) { const j = split.at.get(id); if (j == null) continue; const d = Math.abs(i - j); if (d && (!best || d > best.d)) best = { id, i, j, d }; } });
      if (best) out.push([
        `Your biggest break from the numbers: ${nm(best.id)}, ${tiers[best.i].name} on your list and ${tiers[best.j].name} by the numbers.`,
        `Nobody on your list strays further from the numbers than ${nm(best.id)} (${tiers[best.i].name} for you, ${tiers[best.j].name} by the data).`,
        `${nm(best.id)} is where you and the numbers part ways most: ${tiers[best.i].name} against ${tiers[best.j].name}.`,
      ][(h >>> 3) % 3]);
      else out.push(['You and the numbers agree on every tier.', 'Your list matches the numbers tier for tier.', 'Not one player apart: your list is the numbers.'][(h >>> 3) % 3]);
    }
    return out;
  }
  // Two lists side by side, tier by tier (yours | the other), with the
  // biggest differences marked. left/right: Map(id -> tier index).
  function sideBySide(tiers, left, right, byId, heads) {
    const wrap = el('div', 'cmp');
    const hd = el('div', 'cmp-row cmp-head'); hd.append(el('span', 'cmp-t'), el('b', null, heads[0]), el('b', null, heads[1])); wrap.appendChild(hd);
    const gaps = [...left.keys()].filter((id) => right.has(id)).map((id) => [id, Math.abs(left.get(id) - right.get(id))]).filter(([, d]) => d > 0).sort((a, b) => b[1] - a[1]);
    const top = gaps.length ? gaps[0][1] : 0;
    const big = new Set(gaps.filter(([, d]) => d === top || d >= 2).slice(0, 3).map(([id]) => id));
    const colors = tierColors(tiers.length);
    tiers.forEach((x, i) => {
      const row = el('div', 'cmp-row');
      const t = el('span', 'cmp-t', x.name); t.style.background = colors[i]; row.appendChild(t);
      for (const side of [left, right]) {
        const c = el('div', 'cmp-cell');
        const ids = [...side.keys()].filter((id) => side.get(id) === i && byId.has(id));
        if (!ids.length) c.appendChild(el('span', 'empty', 'Nobody'));
        for (const id of ids) c.appendChild(nameChip(byId.get(id), big.has(id) ? 'big' : left.get(id) !== right.get(id) ? 'off' : ''));
        row.appendChild(c);
      }
      wrap.appendChild(row);
    });
    if (big.size) wrap.appendChild(el('p', 'cmp-key', 'Marked: the biggest differences.'));
    return wrap;
  }

  // ================= one published list =================
  async function listView(T, id, L0) {
    app.textContent = '';
    if (T.slug) app.appendChild(tabs('', T.slug));
    let L = L0;
    try { if (!L) L = await api('list/' + encodeURIComponent(id)); } catch (e) {
      app.appendChild(el('h1', null, T.title));
      const m = el('div', 'msg'); m.appendChild(el('b', null, e.status === 404 ? 'This list is not available.' : "This list couldn't load."));
      m.append(e.status === 404 ? 'It may have been removed.' : 'Refresh to try again.');
      const a = el('a', 'btn', 'Make your own list'); a.href = T.slug ? BASE + T.slug + '/' : BASE; m.appendChild(el('br')); m.appendChild(a);
      app.appendChild(m); return;
    }
    const tiers = Array.isArray(L.tiers) ? L.tiers : TIERS.map((n) => ({ name: n, ids: L.tiers[n] || [] }));
    const pool = new Map((T.items || T.players.map(P)).map((p) => [p.id, p]));
    const byId = new Map(tileLabels(tiers.flatMap((x) => x.ids).filter((x) => pool.has(x)).map((x) => ({ ...pool.get(x) }))).map((p) => [p.id, p]));
    app.appendChild(el('h1', null, T.title));
    const sub = el('p', 'subtitle');
    sub.appendChild(el('b', null, L.name ? `${L.name}'s list` : "A fan's list"));
    sub.append(` · ${fmtDate(L.created)}`);
    app.appendChild(sub);
    // The list as its maker named it.
    const keys = tiers.map((_, i) => 'k' + i);
    const { b, zones } = board('', tiers.map((x) => x.name), keys);
    tiers.forEach((x, i) => {
      const ids = x.ids.filter((id) => byId.has(id));
      if (!ids.length) zones[keys[i]].appendChild(el('span', 'empty', 'Nobody'));
      for (const id of ids) zones[keys[i]].appendChild(tile(byId.get(id), { link: true }));
    });
    app.appendChild(b);
    const mine = store.get('tl-mine') || [];
    const own = mine.includes(L.id);
    const sec = el('section', 'section');
    const sh = el('div', 'section-head'); sh.appendChild(el('h2', null, own ? 'Share your list' : 'Share this list')); sec.appendChild(sh);
    const url = 'https://hoopsmatic.com' + listHref(T.slug, L.id);
    sec.appendChild(shareBlock(T.title, L, url)); app.appendChild(sec);
    const custom = /^c:/.test(T.slug) ? T.slug.slice(2) : null;
    // Stage B: the maker's own list gets "By the numbers", the differences
    // from the list it challenged, and on a recurring board who moved.
    if (own) await afterPublish(T, L, tiers, own);
    const tools = el('div', 'tools');
    const a1 = el('a', 'btn', custom ? 'Rank this list yourself' : own ? 'Edit and republish' : 'Make your own list'); a1.href = custom ? BASE + 'list/?c=' + custom : BASE + T.slug + '/';
    tools.appendChild(a1);
    // CHALLENGE and REMIX (Stage B): the same players and tiers as this list,
    // ranked fresh; or a custom list prefilled with this list's players.
    if (!own) { const ch = el('a', 'btn ghost', 'Challenge this list'); ch.href = (custom ? BASE + 'list/?c=' + custom + '&' : BASE + T.slug + '/?') + 'challenge=' + encodeURIComponent(L.id); tools.appendChild(ch); }
    if (!custom && customOpen(await loadConfig())) { const rx = el('a', 'linkbtn', 'Remix this board'); rx.href = BASE + 'make/?remix=' + encodeURIComponent(T.slug) + '&l=' + encodeURIComponent(L.id); tools.appendChild(rx); }
    let n = null; try { const c = await api('counts'); n = custom ? null : (c.counts || {})[T.slug] || 0; } catch (e) { /* the link still works */ }
    const a2 = el('a', null, n ? `See the fans' results (${n.toLocaleString('en-US')} ${n === 1 ? 'list' : 'lists'})` : "See the fans' results"); a2.href = custom ? BASE + 'list/?c=' + custom + '&view=consensus' : BASE + T.slug + '/consensus/'; a2.style.fontSize = '.85rem';
    tools.appendChild(a2); app.appendChild(tools);
    app.appendChild(reportLink(url));
    if (own) makeAnother();
    badges(L.id, own);
  }

  // The maker's own list (Stage B, Jorge, Nov 26, 2026).
  async function afterPublish(T, L, tiers, own) {
    const custom = /^c:/.test(T.slug);
    const pool = new Map((T.items || T.players.map(P)).map((p) => [p.id, p]));
    const mineMap = new Map(); tiers.forEach((x, i) => { for (const id of x.ids) if (pool.has(id)) mineMap.set(id, i); });
    // 7. By the numbers: the pool's data order cut into your tiers, side by side.
    if (!custom && T.players && T.players.length && mineMap.size >= 2) {
      const split = numbersSplit(T, tiers);
      const sec = el('section', 'section by-numbers');
      const h = el('div', 'section-head'); h.appendChild(el('h2', null, 'By the numbers')); sec.appendChild(h);
      sec.appendChild(el('p', 'note-s', 'Your players in the order the pool was picked from our data, cut into your tiers (the same number in each), next to your list.'));
      for (const line of closestCalls(T, tiers, split, pool, L.id, true)) sec.appendChild(el('p', 'call', line));
      sec.appendChild(sideBySide(tiers, mineMap, split.at, pool, ['Your list', 'By the numbers']));
      app.appendChild(sec);
    }
    // 9. A challenge: where you and the list you challenged differ.
    const chId = (store.get('tl-challenged') || {})[L.id];
    if (chId) {
      try {
        const O = await api('list/' + chId), ot = tiersOf(O.tiers);
        const other = new Map(); ot.forEach((x, i) => { for (const id of x.ids) if (pool.has(id)) other.set(id, i); });
        const same = [...mineMap.keys()].filter((id) => other.get(id) === mineMap.get(id)).length;
        const sec = el('section', 'section challenge-result');
        const h = el('div', 'section-head'); h.appendChild(el('h2', null, `You vs. ${O.name ? O.name : 'the list you challenged'}`)); sec.appendChild(h);
        sec.appendChild(el('p', 'call', same === mineMap.size ? 'Tier for tier, the same list.' : `You agree on ${same} of ${mineMap.size}.`));
        sec.appendChild(sideBySide(tiers, mineMap, other, pool, ['Yours', O.name ? `${O.name}'s` : 'Theirs']));
        const a = el('a', 'linkbtn', 'See their list'); a.href = listHref(T.slug, O.id); sec.appendChild(a);
        app.appendChild(sec);
      } catch (e) { /* their list may have been removed */ }
    }
    // 12. A recurring board: who moved since your previous list here.
    if (T.recurring) {
      const prev = history().filter((x) => x.slug === T.slug && x.id !== L.id && x.at < L.created + 60000).pop();
      if (prev) {
        try {
          const O = await api('list/' + prev.id), ot = tiersOf(O.tiers);
          const before = new Map(); ot.forEach((x, i) => { for (const id of x.ids) before.set(id, scoreAt(i, ot.length)); });
          const now = new Map(); tiers.forEach((x, i) => { for (const id of x.ids) now.set(id, scoreAt(i, tiers.length)); });
          const moves = [...now.keys()].filter((id) => pool.has(id)).map((id) => [id, before.has(id) ? now.get(id) - before.get(id) : null]);
          const up = moves.filter(([, d]) => d > 0).sort((a, b) => b[1] - a[1]), down = moves.filter(([, d]) => d < 0).sort((a, b) => a[1] - b[1]);
          const fresh = moves.filter(([, d]) => d === null), gone = [...before.keys()].filter((id) => pool.has(id) && !now.has(id));
          const sec = el('section', 'section moved');
          const h = el('div', 'section-head'); h.appendChild(el('h2', null, `Who moved since ${fmtDate(O.created)}`)); sec.appendChild(h);
          const row = (label, ids, cls) => { if (!ids.length) return; const r = el('div', 'move-row ' + cls); r.appendChild(el('b', null, label)); for (const id of ids) r.appendChild(nameChip(pool.get(id))); sec.appendChild(r); };
          row('Up', up.map(([id]) => id), 'up'); row('Down', down.map(([id]) => id), 'down'); row('New on your list', fresh.map(([id]) => id), 'new'); row('Off your list', gone, 'gone');
          if (!up.length && !down.length && !fresh.length && !gone.length) sec.appendChild(el('p', 'call', 'Nobody moved. Same list as last time.'));
          const a = el('a', 'linkbtn', 'See your previous list'); a.href = listHref(T.slug, O.id); sec.appendChild(a);
          app.appendChild(sec);
        } catch (e) { /* the old list may have been removed */ }
      }
    }
  }

  // After publishing: "Make another", three ideas this browser hasn't used.
  async function makeAnother() {
    if (!customOpen(await loadConfig())) return;
    const used = new Set(usedIdeas());
    const pick = ideasToday(await loadIdeas()).filter((i) => !used.has(i.id)).slice(0, 3);
    if (!pick.length) return;
    const sec = el('section', 'section');
    const h = el('div', 'section-head'); h.appendChild(el('h2', null, 'Make another')); sec.appendChild(h);
    const box = el('div', 'ideas'); for (const i of pick) box.appendChild(ideaButton(i)); sec.appendChild(box);
    const a = el('a', 'linkbtn', 'Start from scratch'); a.href = BASE + 'make/'; sec.appendChild(a);
    app.appendChild(sec);
  }

  // ---------- badges (hoopsmatic-badges, game id "tierlists") ----------
  // The receipt from the publish reply goes to the shared games script
  // (/hoopsmatic-games.js), which shows the badge card inside the page, in
  // #games-promo. No pop-up. Only on the maker's own list, only once.
  function badges(listId, own) {
    const pend = store.get('tl-badge');
    if (!own || !pend || pend.id !== listId || typeof pend.receipt !== 'string') return;
    store.set('tl-badge', null);
    const host = el('div'); host.id = 'games-promo'; app.appendChild(host);
    try { if (window.HMGames && typeof window.HMGames.badgeResult === 'function') window.HMGames.badgeResult('tierlists', pend.receipt); } catch (e) { /* badges are extra */ }
  }

  // ---------- the 73-9 share block ----------
  // The six icons, copied from Deep Cut's (the 73-9 game's) share block.
  const SOC_ICON = {
    x:'<svg viewBox="0 0 24 24"><path fill="currentColor" d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.41l-5.8-7.58-6.64 7.58H.47l8.6-9.83L0 1.15h7.59l5.24 6.93zM17.61 20.64h2.04L6.49 3.24H4.3z"/></svg>',
    bsky:'<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 10.8C10.91 8.69 7.95 4.75 5.2 2.81 2.57.94 1.56 1.27.9 1.57.14 1.91 0 3.08 0 3.77c0 .69.38 5.65.62 6.48.82 2.74 3.71 3.66 6.38 3.36-3.91.58-7.39 2.01-2.83 7.08 5.01 5.19 6.87-1.11 7.82-4.31.95 3.2 2.05 9.27 7.73 4.31 4.27-4.31 1.17-6.5-2.74-7.08 2.67.3 5.57-.63 6.38-3.36C23.62 9.42 24 4.46 24 3.77c0-.69-.14-1.86-.9-2.2-.66-.3-1.66-.62-4.3 1.24C16.05 4.75 13.09 8.69 12 10.8z"/></svg>',
    fb:'<svg viewBox="0 0 24 24"><path fill="currentColor" d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07c0 6.02 4.39 11.01 10.13 11.93v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.25h3.33l-.53 3.49h-2.8v8.44C19.61 23.08 24 18.09 24 12.07z"/></svg>',
    wa:'<svg viewBox="0 0 24 24"><path fill="currentColor" d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15s-.77.97-.94 1.16c-.17.2-.35.22-.64.08-.3-.15-1.26-.47-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.14-.18.19-.3.29-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.07c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35M12.05 21.79h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.83 9.83 0 0 1 2.89 6.99c0 5.45-4.43 9.88-9.88 9.88M20.46 3.49A11.81 11.81 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89a11.82 11.82 0 0 0-3.48-8.42"/></svg>',
    reddit:'<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zm5.01 4.74c.69 0 1.25.56 1.25 1.25a1.25 1.25 0 0 1-2.5.06l-2.6-.55-.8 3.75c1.83.07 3.48.63 4.68 1.49.31-.31.73-.49 1.21-.49.97 0 1.75.79 1.75 1.75 0 .72-.44 1.33-1.01 1.61.03.17.04.34.04.52 0 2.7-3.13 4.87-7 4.87-3.88 0-7-2.17-7-4.87 0-.18.01-.37.04-.53A1.75 1.75 0 0 1 4.03 12c0-.97.79-1.75 1.75-1.75.46 0 .9.2 1.21.49 1.21-.88 2.88-1.43 4.74-1.49l.89-4.18a.34.34 0 0 1 .14-.2.35.35 0 0 1 .24-.04l2.91.62a1.21 1.21 0 0 1 1.11-.7zM9.25 12c-.69 0-1.25.56-1.25 1.25 0 .69.56 1.25 1.25 1.25.69 0 1.25-.56 1.25-1.25 0-.69-.56-1.25-1.25-1.25zm5.5 0c-.69 0-1.25.56-1.25 1.25 0 .69.56 1.25 1.25 1.25.69 0 1.25-.56 1.25-1.25 0-.69-.56-1.25-1.25-1.25zm-5.47 3.99a.33.33 0 0 0-.23.09.33.33 0 0 0 0 .47c.84.84 2.48.91 2.96.91.48 0 2.11-.06 2.96-.91a.36.36 0 0 0 .03-.47.33.33 0 0 0-.46 0c-.55.53-1.69.73-2.51.73-.83 0-1.98-.2-2.51-.73a.33.33 0 0 0-.24-.09z"/></svg>',
    telegram:'<svg viewBox="0 0 24 24"><path fill="currentColor" d="M11.94 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.06 0zm4.96 7.22c.1 0 .32.02.47.14a.51.51 0 0 1 .17.33c.02.09.04.31.02.47-.18 1.9-.96 6.5-1.36 8.63-.17.9-.5 1.2-.82 1.23-.7.06-1.23-.46-1.9-.9-1.06-.7-1.65-1.12-2.68-1.8-1.19-.78-.42-1.21.26-1.91.18-.18 3.25-2.98 3.31-3.23 0-.03.01-.15-.06-.21-.07-.06-.17-.04-.25-.02-.1.02-1.79 1.14-5.06 3.34-.48.33-.91.49-1.3.48-.43 0-1.25-.24-1.86-.44-.75-.24-1.35-.37-1.3-.79.03-.21.33-.43.89-.66 3.5-1.52 5.83-2.53 7-3.01 3.33-1.39 4.02-1.63 4.48-1.63z"/></svg>'
  };
  const SOC = [['x', 'X'], ['bsky', 'Bluesky'], ['fb', 'Facebook'], ['wa', 'WhatsApp'], ['reddit', 'Reddit'], ['telegram', 'Telegram']];
  // The share panel, in the page under a published list (never a pop-up).
  // The picture is drawn by the tier-lists server (/tier-lists/api/image/
  // <id>.png, headshots through our own proxy): 1080x1350 by default or
  // 1080x1080. The same file is the list link's preview. "Save image"
  // downloads it; on a phone, "Share image" hands the file itself to the
  // share sheet where the browser allows files, else the link.
  function shareBlock(title, L, url) {
    const text = `${L.name ? L.name + "'s" : 'My'} ${title} tier list on HoopsMatic`;
    const box = el('div', 'share-box');
    let size = '1350';
    const sizes = el('div', 'share-sizes'); sizes.setAttribute('role', 'group'); sizes.setAttribute('aria-label', 'Image size');
    const szBtn = {};
    for (const [k, lab] of [['1350', '1080 x 1350'], ['1080', '1080 x 1080']]) {
      const b = el('button', null, lab); b.type = 'button'; b.setAttribute('aria-pressed', String(k === size)); szBtn[k] = b;
      b.addEventListener('click', () => { size = k; for (const x in szBtn) szBtn[x].setAttribute('aria-pressed', String(x === k)); show(); });
      sizes.appendChild(b);
    }
    box.appendChild(sizes);
    const img = el('img', 'share-img'); img.alt = `${title} tier list: the S to D tiers`; img.width = 1080; img.height = 1350; img.decoding = 'async';
    box.appendChild(img);
    const imgUrl = () => API + 'image/' + L.id + '.png' + (size === '1080' ? '?size=1080' : '');
    function show() { img.classList.toggle('sq', size === '1080'); img.height = size === '1080' ? 1080 : 1350; img.src = imgUrl(); }
    show();
    const btns = el('div', 'share-btns');
    const save = el('button', 'btn', 'Save image'); save.type = 'button';
    const share = el('button', 'btn ghost', 'Share image'); share.type = 'button';
    btns.append(save, share); box.appendChild(btns);
    const link = el('div', 'share-link');
    const inp = el('input', 'share-url'); inp.readOnly = true; inp.value = url; inp.setAttribute('aria-label', 'Share link');
    const copy = el('button', 'share-copybtn', 'Copy'); copy.type = 'button';
    link.append(inp, copy); box.appendChild(link);
    const soc = el('div', 'share-social');
    const enc = encodeURIComponent, u = enc(url), t = enc(text), tu = enc(text + ' ' + url);
    const go = { x: 'https://twitter.com/intent/tweet?text=' + t + '&url=' + u, bsky: 'https://bsky.app/intent/compose?text=' + tu, fb: 'https://www.facebook.com/sharer/sharer.php?u=' + u,
      wa: 'https://wa.me/?text=' + tu, reddit: 'https://www.reddit.com/submit?url=' + u + '&title=' + t, telegram: 'https://t.me/share/url?url=' + u + '&text=' + t };
    for (const [k, name] of SOC) {
      const b = el('button', 'soc soc-' + k); b.type = 'button'; b.setAttribute('aria-label', 'Share on ' + name);
      b.innerHTML = SOC_ICON[k]; b.appendChild(el('span', null, name));
      b.addEventListener('click', () => window.open(go[k], '_blank', 'noopener,noreferrer'));
      soc.appendChild(b);
    }
    box.appendChild(soc);
    const msg = el('div', 'share-msg'); msg.setAttribute('aria-live', 'polite'); box.appendChild(msg);
    const fileName = () => (title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tier-list') + '-' + (size === '1080' ? 'square' : 'tall') + '.png';
    async function file() {
      const r = await fetch(imgUrl());
      if (!r.ok) throw new Error('image');
      return new File([await r.blob()], fileName(), { type: 'image/png' });
    }
    save.addEventListener('click', async () => {
      msg.textContent = 'Getting the image...';
      try {
        const f = await file(); const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        msg.textContent = 'Image saved.';
      } catch (e) { msg.textContent = "The image couldn't be saved. Try again in a moment."; }
    });
    share.addEventListener('click', async () => {
      try {
        const f = await file();
        if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: text, text: text + ' ' + url }); msg.textContent = ''; return; }
        if (navigator.share) { await navigator.share({ title: text, text, url }); return; }
        await navigator.clipboard.writeText(text + ' ' + url); msg.textContent = 'This browser cannot share files: the link is copied instead.';
      } catch (e) { if (!e || e.name !== 'AbortError') msg.textContent = 'Sharing is blocked here. Use Save image or the buttons below.'; }
    });
    inp.addEventListener('click', () => inp.select());
    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(text + '\n' + url); msg.textContent = 'Text + link copied.'; } catch (e) { msg.textContent = 'Copy blocked here.'; } });
    return box;
  }

  // ================= make your own list (Stage 2) =================
  // A title (up to 80 characters), then 3 to 100 items: players and teams
  // picked from our database (public/players.json) or typed text (up to 40
  // characters, a text tile). Then the same ranking screen; publishing sends
  // the items with the ranking. The draft is kept in this browser.
  const TITLE_MAX = 80, TEXT_MAX = 40, MIN_ITEMS = 3, MAX_ITEMS = 100;
  // LIST IDEAS (public/ideas.json, built from our data): today's order. The
  // ideas in season this month come first (NBA Cup Nov-Dec, All-Star and the
  // trade deadline Feb, playoffs Apr-Jun, the draft Jun), then the rest; each
  // group in an order that changes every day and is the same for everyone.
  let IDEAS = null;
  async function loadIdeas() {
    if (IDEAS) return IDEAS;
    try { IDEAS = (await (await fetch(BASE + 'ideas.json', { cache: 'no-cache' })).json()).ideas || []; } catch (e) { IDEAS = []; }
    return IDEAS;
  }
  function ideasToday(list, d = new Date()) {
    const day = Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000), month = d.getMonth() + 1;
    const h = (s) => { let x = 2166136261 ^ day; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
    const shuffled = (a) => a.slice().sort((x, y) => h(x.id) - h(y.id));
    const now = list.filter((i) => i.months && i.months.includes(month));
    return [...shuffled(now), ...shuffled(list.filter((i) => !now.includes(i)))];
  }
  const usedIdeas = () => (Array.isArray(store.get('tl-ideas-used')) ? store.get('tl-ideas-used') : []);
  // An idea as a button: its title and what it fills.
  function ideaButton(i, onPick) {
    const b = el(onPick ? 'button' : 'a', 'idea');
    if (onPick) { b.type = 'button'; b.addEventListener('click', () => onPick(i)); } else b.href = BASE + 'make/?idea=' + encodeURIComponent(i.id);
    b.appendChild(el('span', 'nm', i.title));
    const n = (i.items || i.teams || []).length;
    b.appendChild(el('small', null, n ? `${n} ${i.teams ? 'teams' : 'players'} filled in` : 'You add the items'));
    return b;
  }
  async function make() {
    app.textContent = '';
    if (!customOpen(await loadConfig())) {
      app.appendChild(el('h1', null, 'Make your own tier list'));
      const m = el('div', 'msg'); m.appendChild(el('b', null, 'Coming soon')); m.append('Making your own list opens soon. Meanwhile, rank one of ours.');
      m.appendChild(el('br')); const a = el('a', 'btn', 'All tier lists'); a.href = BASE; m.appendChild(a); app.appendChild(m); return;
    }
    // REMIX (Stage B): /make/?remix=<board>[&l=<list>]: a custom list prefilled
    // with that list's players (or the board's top 25 by its pick order), in a
    // draft of its own (tl-remix-<board>), published with via "remix".
    const qs = new URLSearchParams(location.search);
    const remixT = qs.get('remix') ? (await loadTemplates(), templateOf(qs.get('remix'))) : null;
    const DKEY = remixT ? 'tl-remix-' + remixT.slug : 'tl-make';
    if (remixT && !store.get(DKEY)) {
      let ids = remixT.players.slice().sort((a, b) => a[5] - b[5]).slice(0, 25).map((r) => r[0]);
      const l = qs.get('l');
      if (l && /^[A-Za-z0-9]{8}$/.test(l)) { try { const L = await api('list/' + l); if (L.slug === remixT.slug) ids = tiersOf(L.tiers).flatMap((x) => x.ids); } catch (e) { /* the top 25 then */ } }
      const inPool = new Set(remixT.players.map((r) => r[0]));
      store.set(DKEY, { title: `${remixT.title}, remixed`.slice(0, TITLE_MAX), items: ids.filter((x) => inPool.has(x)).slice(0, MAX_ITEMS).map((p) => ({ p })), idea: null });
    }
    const draft = store.get(DKEY) || {};
    let title = typeof draft.title === 'string' ? draft.title.slice(0, TITLE_MAX) : '';
    let items = Array.isArray(draft.items) ? draft.items.filter((x) => x && (x.p || x.t || x.x)).slice(0, MAX_ITEMS) : [];
    let idea = typeof draft.idea === 'string' ? draft.idea : null;
    const save = () => store.set(DKEY, { title, items, idea });
    const nav = el('nav', 'tabs'); const back = el('a', null, 'All tier lists'); back.href = BASE; nav.appendChild(back); app.appendChild(nav);
    app.appendChild(el('h1', null, remixT ? `Remix: ${remixT.title}` : 'Make your own tier list'));
    app.appendChild(el('p', 'subtitle', remixT ? 'Your own version of the board: change the title, take players off, add anyone or anything (3 to 100 items), then rank them.' : 'Give it a title, add 3 to 100 items (NBA players, teams or anything you type), then rank them S to D.'));
    // Ideas: six at a time, in the page (wrapping rows), "More ideas" for the next six.
    const s0 = el('section', 'section');
    const h0 = el('div', 'section-head'); h0.appendChild(el('h2', null, 'Ideas')); s0.appendChild(h0);
    const ideaBox = el('div', 'ideas'); s0.appendChild(ideaBox);
    const more = el('button', 'linkbtn', 'More ideas'); more.type = 'button'; s0.appendChild(more);
    app.appendChild(s0);
    let order = [], at = 0;
    function showIdeas() {
      ideaBox.textContent = '';
      for (let k = 0; k < Math.min(6, order.length); k++) ideaBox.appendChild(ideaButton(order[(at + k) % order.length], applyIdea));
      more.classList.toggle('hide', order.length <= 6);
    }
    more.addEventListener('click', () => { at = (at + 6) % Math.max(1, order.length); showIdeas(); });
    // Title
    const s1 = el('section', 'section');
    const h1 = el('div', 'section-head'); h1.appendChild(el('h2', null, 'Title')); const tc = el('span', 'count'); h1.appendChild(tc); s1.appendChild(h1);
    const ti = el('input', 'field'); ti.maxLength = TITLE_MAX; ti.placeholder = 'Best dunkers of the 2000s'; ti.value = title; ti.setAttribute('aria-label', 'List title');
    s1.appendChild(ti); app.appendChild(s1);
    // Items
    const s2 = el('section', 'section');
    const h2 = el('div', 'section-head'); h2.appendChild(el('h2', null, 'Items')); const ic = el('span', 'count'); h2.appendChild(ic); s2.appendChild(h2);
    const q = el('input', 'field'); q.placeholder = 'Search a player or team, or type anything'; q.maxLength = TEXT_MAX; q.setAttribute('aria-label', 'Add an item'); q.autocomplete = 'off';
    s2.appendChild(q);
    const results = el('div', 'results'); results.setAttribute('aria-live', 'polite'); s2.appendChild(results);
    const chosen = el('div', 'pool chosen'); s2.appendChild(chosen);
    app.appendChild(s2);
    const go = el('button', 'btn', 'Rank them'); go.type = 'button';
    const note = el('p', 'note'); note.setAttribute('aria-live', 'polite');
    const tools = el('div', 'tools'); const clear = el('button', 'linkbtn', 'Start over'); clear.type = 'button'; tools.append(go, clear);
    app.appendChild(tools); app.appendChild(note);

    // The database loads in the background; typing works at once (text
    // items), and the search fills in as soon as it arrives.
    let DB = { players: [], teams: [] }, pById = new Map(), tById = new Map(), idx = [];
    const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, '');
    const asP = (x) => x.p ? { id: 'p:' + x.p, name: (pById.get(x.p) || [])[1] || x.p, nba: (pById.get(x.p) || [])[2] || 0, link: (pById.get(x.p) || [])[3] || '', team: (pById.get(x.p) || [])[4] || '' }
      : x.t ? { id: 't:' + x.t, name: (tById.get(x.t) || [])[1] || x.t, logo: x.t, link: (tById.get(x.t) || [])[2] || '', team: 'Team' }
      : { id: 'x:' + x.x.toLowerCase(), name: x.x, text: true };
    const has = (key) => items.some((x) => asP(x).id === key);
    function add(x) {
      if (items.length >= MAX_ITEMS) { note.textContent = `That's ${MAX_ITEMS} items, the most a list can have.`; return; }
      if (has(asP(x).id)) { note.textContent = 'Already on the list.'; return; }
      items.push(x); save(); q.value = ''; search(); draw(); q.focus();
    }
    function search() {
      results.textContent = '';
      const v = q.value.trim(), f = fold(v);
      if (!v) return;
      const teams = f.length >= 2 ? DB.teams.filter((r) => fold(r[1]).includes(f) || r[0] === f).slice(0, 3) : [];
      const ps = f.length >= 2 ? idx.filter(([n]) => n.includes(f)).sort((a, b) => (a[0].startsWith(f) ? 0 : 1) - (b[0].startsWith(f) ? 0 : 1) || (b[1][2] ? 1 : 0) - (a[1][2] ? 1 : 0)).slice(0, 8).map((x) => x[1]) : [];
      for (const r of teams) results.appendChild(resultRow({ t: r[0] }, r[1], 'Team'));
      for (const r of ps) results.appendChild(resultRow({ p: r[0] }, r[1], r[4]));
      const typed = el('button', 'res typed'); typed.type = 'button';
      typed.appendChild(el('span', 'nm', `Add "${v}" as text`)); typed.appendChild(el('small', null, 'A text tile, no picture'));
      typed.addEventListener('click', () => add({ x: v.replace(/\s+/g, ' ').slice(0, TEXT_MAX) }));
      results.appendChild(typed);
    }
    function resultRow(x, name, meta) {
      const b = el('button', 'res'); b.type = 'button';
      b.appendChild(frame(asP(x)));
      const w = el('span', 'who'); w.appendChild(el('span', 'nm', name)); w.appendChild(el('small', null, meta || '')); b.appendChild(w);
      b.addEventListener('click', () => add(x));
      return b;
    }
    function draw() {
      tc.textContent = `${ti.value.length} / ${TITLE_MAX}`;
      ic.textContent = `${items.length} of ${MAX_ITEMS} (at least ${MIN_ITEMS})`;
      chosen.textContent = '';
      if (!items.length) chosen.appendChild(el('span', 'empty', 'No items yet.'));
      const labelled = tileLabels(items.map(asP));
      items.forEach((x, i) => {
        const p = labelled[i];
        const tl = el('button', 'tile'); tl.type = 'button'; tl.title = 'Remove ' + p.name; tl.setAttribute('aria-label', 'Remove ' + p.name);
        tl.appendChild(frame(p)); tl.appendChild(el('span', 'nm', p.label));
        tl.appendChild(el('span', 'x', 'Remove'));
        tl.addEventListener('click', () => { items.splice(i, 1); save(); draw(); });
        chosen.appendChild(tl);
      });
      go.disabled = !(ti.value.trim() && items.length >= MIN_ITEMS);
      if (!note.classList.contains('err')) note.textContent = go.disabled ? (ti.value.trim() ? `Add at least ${MIN_ITEMS} items.` : 'Give your list a title.') : 'Tap an item to take it off. Ready to rank?';
    }
    ti.addEventListener('input', () => { title = ti.value; idea = null; save(); note.classList.remove('err'); draw(); });
    // An idea fills the title, and for a data idea the items too (replacing the list).
    function applyIdea(i) {
      title = i.title.slice(0, TITLE_MAX); ti.value = title; idea = i.id;
      if (i.items || i.teams) items = [...(i.items || []).map((p) => ({ p })), ...(i.teams || []).map((t) => ({ t }))].slice(0, MAX_ITEMS);
      save(); note.classList.remove('err'); draw();
      note.textContent = i.items || i.teams ? `Filled in: ${items.length} items. Take any off or add your own, then rank them.` : 'Title filled in. Now add your items.';
      s1.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    loadIdeas().then((list) => {
      order = ideasToday(list); showIdeas();
      const want = new URLSearchParams(location.search).get('idea');
      const i = want && list.find((x) => x.id === want);
      if (i) applyIdea(i);
    });
    q.addEventListener('input', search);
    fetch(BASE + 'players.json', { cache: 'force-cache' }).then((r) => r.json()).then((d) => {
      DB = d; pById = new Map(DB.players.map((r) => [r[0], r])); tById = new Map(DB.teams.map((r) => [r[0], r]));
      idx = DB.players.map((r) => [fold(r[1]), r]); draw(); search();
    }).catch(() => { /* typed items still work */ });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const first = results.querySelector('.res'); if (first) first.click(); } });
    clear.addEventListener('click', () => { items = []; title = ''; ti.value = ''; save(); draw(); });
    go.addEventListener('click', () => {
      const T = { slug: remixT ? 'c:remix-' + remixT.slug : 'c:new', draftKey: DKEY, ...(remixT ? { remix: remixT.slug } : {}), title: ti.value.trim().slice(0, TITLE_MAX), blurb: '', idea, items: items.map((x, i) => ({ ...asP(x), id: 'i' + i })), make: items.map((x) => (x.p ? { p: x.p } : x.t ? { t: x.t } : { x: x.x })) };
      store.set('tl-rank-' + T.slug, null);
      rank(T); window.scrollTo(0, 0);
    });
    draw();
  }

  // ================= a custom list: its page, ranking it, its consensus =================
  async function customPage() {
    const qs = new URLSearchParams(location.search);
    const l = qs.get('l'), c = qs.get('c');
    const fail = (msg) => { app.textContent = ''; app.appendChild(el('h1', null, 'Tier list')); const m = el('div', 'msg'); m.appendChild(el('b', null, msg)); m.append('It may have been removed.'); m.appendChild(el('br')); const a = el('a', 'btn', 'All tier lists'); a.href = BASE; m.appendChild(a); app.appendChild(m); };
    let L = null, cid = c && /^[A-Za-z0-9]{8}$/.test(c) ? c : null;
    if (l && /^[A-Za-z0-9]{8}$/.test(l)) {
      try { L = await api('list/' + l); } catch (e) { return fail(e.status === 404 ? 'This list is not available.' : "This list couldn't load."); }
      const m = /^c:([A-Za-z0-9]{8})$/.exec(L.slug || '');
      if (!m) { location.replace(BASE + L.slug + '/?l=' + l); return; }
      cid = m[1];
    }
    if (!cid) return fail('This list is not available.');
    let C;
    try { C = await api('custom/' + cid); } catch (e) { return fail(e.status === 404 ? 'This list is not available.' : "This list couldn't load."); }
    const T = { slug: 'c:' + cid, title: C.title, blurb: '', items: C.items.map(PC) };
    if (L) return listView(T, L.id, L);
    if (qs.get('view') === 'consensus') return consensus(T);
    const ch = qs.get('challenge');
    if (ch && /^[A-Za-z0-9]{8}$/.test(ch)) return challenge(T, ch);
    return rank(T);
  }

  // Challenge a published list (Stage B): load it, then rank its players.
  async function challenge(T, id) {
    let L;
    try { L = await api('list/' + id); } catch (e) { return rank(T); }
    if (L.slug !== T.slug) return rank(T);
    return rank(T, { challenge: L });
  }

  // ================= the fans' consensus =================
  async function consensus(T) {
    app.textContent = '';
    app.appendChild(tabs('consensus', T.slug));
    const custom = /^c:/.test(T.slug) ? T.slug.slice(2) : null;
    app.appendChild(el('h1', null, `${T.title}: the fans' consensus`));
    const sub = el('p', 'subtitle'); app.appendChild(sub);
    let C;
    try { C = await api('consensus/' + T.slug); } catch (e) {
      sub.textContent = T.blurb;
      const m = el('div', 'msg'); m.appendChild(el('b', null, "The consensus couldn't load.")); m.append('Refresh to try again.'); app.appendChild(m); return;
    }
    // FAN RESULTS (Stage B, Jorge, Nov 26, 2026). No lists yet: the board by
    // the numbers and a nudge to be first. Under 10: "Early results", the
    // average so far. From 10: the consensus and the most divisive players.
    const need = C.need || NEED;
    const lists = (k) => `${k.toLocaleString('en-US')} ${k === 1 ? 'list' : 'lists'}`;
    if (!C.lists || !C.players || !C.players.length) {
      sub.textContent = T.blurb;
      const m = el('div', 'msg');
      m.appendChild(el('b', null, 'No lists yet'));
      m.append(`Be the first. Rank it, publish, and share your link: results show up here as lists come in, and the fans' consensus settles at ${need}.`);
      m.appendChild(el('br'));
      const a = el('a', 'btn', custom ? 'Rank this list yourself' : 'Make your list'); a.href = custom ? BASE + 'list/?c=' + custom : BASE + T.slug + '/'; m.appendChild(a);
      app.appendChild(m);
      if (!custom && T.players) {
        // The top 10 by the numbers, cut into the board's tiers as evenly as they go.
        const names = tiersFor(T), top = T.players.slice().sort((a, b) => a[5] - b[5]).slice(0, QUICK).map((r) => r[0]);
        const k = names.length, tiers = names.map((n, i) => ({ name: n, ids: top.slice(Math.round((i * top.length) / k), Math.round(((i + 1) * top.length) / k)) }));
        const pool = new Map(T.players.map((r) => [r[0], P(r)]));
        const split = numbersSplit(T, tiers);
        const sec = el('section', 'section by-numbers');
        const h = el('div', 'section-head'); h.appendChild(el('h2', null, 'By the numbers')); sec.appendChild(h);
        sec.appendChild(el('p', 'note-s', 'The top 10 in the order the pool was picked from our data, cut into the board\'s tiers. Where would you move them?'));
        for (const line of closestCalls(T, tiers, split, pool, T.slug, false)) sec.appendChild(el('p', 'call', line));
        const { b, zones } = board('', tiers.map((x) => x.name), tiers.map((_, i) => 'n' + i));
        const lab = new Map(tileLabels(top.map((id) => ({ ...pool.get(id) }))).map((p) => [p.id, p]));
        tiers.forEach((x, i) => { for (const id of x.ids) zones['n' + i].appendChild(tile(lab.get(id), { link: true })); });
        sec.appendChild(b); app.appendChild(sec);
      }
      return;
    }
    const early = !C.ready;
    if (early) {
      app.querySelector('h1').textContent = `${T.title}: early results`;
      sub.textContent = `Early results: ${lists(C.lists)} so far. The fans' consensus settles at ${need}; until then a few lists can swing it. Each player is averaged over the lists that ranked him: a list's top tier scores 100, its bottom tier 0. ${T.blurb || ''}`;
    } else sub.textContent = `The average of ${C.lists.toLocaleString('en-US')} published lists on one scale, whatever their tiers: a list's top tier scores 100, its bottom tier 0, the rest evenly between, and each player is averaged over the lists that ranked him. S from 87.5, A from 62.5, B from 37.5, C from 12.5. ${T.blurb || ''}`;
    // The written intro (built by the server from the votes; the page's HTML carries it too).
    if (C.intro) app.insertBefore(el('p', 'intro', C.intro), sub);
    const pl = new Map((T.items || T.players.map(P)).map((p) => [p.id, p]));
    const byId = new Map(tileLabels(C.players.filter((x) => pl.has(x.id)).map((x) => ({ ...pl.get(x.id) }))).map((p) => [p.id, p]));
    const { b, zones } = board();
    for (const t of TIERS) {
      const ps = C.players.filter((x) => x.tier === t && byId.has(x.id));
      if (!ps.length) zones[t].appendChild(el('span', 'empty', 'Nobody'));
      for (const x of ps) zones[t].appendChild(tile(byId.get(x.id), { link: true, avg: x.avg }));
    }
    app.appendChild(b);
    const sec = el('section', 'section');
    const h = el('div', 'section-head'); h.appendChild(el('h2', null, 'Every player')); h.appendChild(el('span', 'count', 'score · % in a top tier')); sec.appendChild(h);
    const rows = el('div', 'rows');
    C.players.forEach((x, i) => {
      const p = byId.get(x.id); if (!p) return;
      const r = el('div', 'row');
      r.appendChild(el('span', 'rk', String(i + 1)));
      r.appendChild(frame(p));
      const nm = el('span', 'nm'); const chip = el('span', 'chip', x.tier); chip.style.background = TIER_HEX[x.tier]; nm.appendChild(chip);
      const a = el(p.link ? 'a' : 'span', p.link ? null : 'tx', splitName(p.name).filter(Boolean).join(' ')); if (p.link) a.href = p.link; nm.appendChild(a); if (p.team) nm.appendChild(el('small', null, p.team)); r.appendChild(nm);
      const v = el('span', 'v', String(Math.round(x.avg))); v.appendChild(el('small', null, Math.round(x.s * 100) + '% top')); r.appendChild(v);
      rows.appendChild(r);
    });
    sec.appendChild(rows); app.appendChild(sec);
    // Most divisive (from 10 lists): the widest spread of scores.
    if (!early && C.divisive && C.divisive.length) {
      const ds = el('section', 'section divisive');
      const dh = el('div', 'section-head'); dh.appendChild(el('h2', null, 'Most divisive players')); dh.appendChild(el('span', 'count', 'where the lists disagree most')); ds.appendChild(dh);
      const dr = el('div', 'rows');
      for (const x of C.divisive) {
        const p = byId.get(x.id); if (!p) continue;
        const r = el('div', 'row');
        r.appendChild(frame(p));
        const nm = el('span', 'nm'); const a = el(p.link ? 'a' : 'span', p.link ? null : 'tx', splitName(p.name).filter(Boolean).join(' ')); if (p.link) a.href = p.link; nm.appendChild(a);
        nm.appendChild(el('small', null, `${Math.round(x.top * 100)}% put him in their top tier, ${Math.round(x.low * 100)}% in the bottom half (${lists(x.n)})`)); r.appendChild(nm);
        dr.appendChild(r);
      }
      ds.appendChild(dr); app.appendChild(ds);
    }
    const tools = el('div', 'tools');
    const a1 = el('a', 'btn', custom ? 'Rank this list yourself' : 'Make your list'); a1.href = custom ? BASE + 'list/?c=' + custom : BASE + T.slug + '/';
    tools.appendChild(a1);
    if (!custom && customOpen(await loadConfig())) { const rx = el('a', 'linkbtn', 'Remix this board'); rx.href = BASE + 'make/?remix=' + encodeURIComponent(T.slug); tools.appendChild(rx); }
    app.appendChild(tools);
  }

  // ================= start =================
  (async () => {
    try {
      if (page === 'home') return await home();
      if (page === 'make') return await make();
      if (page === 'custom') return await customPage();
      await loadTemplates();
      const T = templateOf(slug);
      if (!T) return;
      if (page === 'consensus') return await consensus(T);
      const qs = new URLSearchParams(location.search), l = qs.get('l'), ch = qs.get('challenge');
      if (l && /^[A-Za-z0-9]{8}$/.test(l)) return await listView(T, l);
      if (ch && /^[A-Za-z0-9]{8}$/.test(ch)) return await challenge(T, ch);
      rank(T);
    } catch (e) {
      const m = el('div', 'msg'); m.appendChild(el('b', null, "This page couldn't load.")); m.append('Refresh to try again.'); app.appendChild(m);
    }
  })();
})();
