#!/usr/bin/env node
/**
 * Offline end-to-end tests for KHInsider FLAC Downloader.
 *
 * Runs the userscript inside a Node `vm` sandbox with a mock DOM and a mock
 * GM.xmlHttpRequest, then drives the panel like a user would and asserts on
 * the observable results (downloads, request counts, log lines, settings).
 *
 * Usage: node tests/test-harness.mjs [path/to/KHInsider-FLAC-Downloader.user.js]
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const scriptPath = process.argv[2]
  || path.join(__dirname, '..', 'KHInsider-FLAC-Downloader.user.js');
const src = fs.readFileSync(scriptPath, 'utf8');

// ── test bookkeeping ─────────────────────────────────────────────────────────
let passes = 0, failures = 0;
const scopeName = [];
function assert(cond, msg) {
  if (cond) { passes++; }
  else { failures++; console.error(`  FAIL [${scopeName.join(' / ')}]: ${msg}`); }
}
function assertEq(a, b, msg) {
  assert(Object.is(a, b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
}
function assertIncludes(hay, needle, msg) {
  assert(String(hay).includes(needle), `${msg} (missing ${JSON.stringify(needle)} in ${JSON.stringify(String(hay).slice(0, 200))})`);
}

// ── shared mock state (reset per scenario) ───────────────────────────────────
const mock = { downloads: [], xhrCalls: [], elements: new Map(), css: '', blobCount: 0 };

function el(tag) {
  return {
    tagName: String(tag || 'div').toUpperCase(),
    children: [],
    style: {},
    className: '',
    textContent: '',
    innerHTML: '',
    _attrs: {},
    _listeners: {},
    disabled: false,
    value: '',
    checked: false,
    scrollTop: 0,
    scrollHeight: 0,
    download: '',
    rel: '',
    href: '',
    id: '',
    setAttribute(k, v) { this._attrs[k] = String(v); if (k === 'href') this.href = String(v); },
    getAttribute(k) { return k in this._attrs ? this._attrs[k] : null; },
    appendChild(c) { this.children.push(c); return c; },
    remove() { this._removed = true; },
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    click() {
      (this._listeners.click || []).slice().forEach(fn => fn.call(this, { preventDefault() {} }));
      if (this.tagName === 'A' && this.download) mock.downloads.push({ name: this.download, href: this.href });
    },
    closest(sel) { return sel === 'tr' && this._row ? this._row : null; },
    querySelector(sel) { return sel === 'td' && this._firstCell ? this._firstCell : null; },
    querySelectorAll(sel) {
      if (sel === 'td' && this._cells) return this._cells;
      return sel === 'a[href]' && this._anchors ? this._anchors : [];
    },
  };
}

const ALBUM = 'https://downloads.khinsider.com/game-soundtracks/album/test-album';
const TRACKS = [
  { name: 'Song One', num: 1 },
  { name: 'Song Two', num: 2 },
  { name: 'AC/DC: Best?', num: 3 },
  { name: 'No Flac Here', num: 4 },
  { name: 'Dead Link', num: 5, dead: true },
  { name: 'L'.repeat(200), num: 6 },
  { name: 'Trap Song', num: 7 }, // its page only links to itself (must be filtered out)
];

function trackPageUrl(t) { return `${ALBUM}/${encodeURIComponent(t.name)}.mp3`; }

function trackPageHtml(t) {
  if (t.dead) return 'HTTP404';
  const enc = encodeURIComponent(t.name);
  switch (t.name) {
    case 'Song One':
      return `<div id="pageContent">
        <p><a href="https://vgmsite.com/soundtracks/test-album/01-song-one.flac">FLAC</a></p>
        <p><a href="https://vgmdownloads.com/soundtracks/test-album/01-song-one.mp3">MP3</a></p>
        <a href="../${encodeURIComponent('Song Two')}.mp3">next song</a>
      </div>`;
    case 'Song Two':
      return `<div id="pageContent">
        <a href="//vgmsite.com/soundtracks/test-album/02-song-two.flac">FLAC</a>
        <a href="https://vgmtreasurechest.com/soundtracks/test-album/02-song-two-mirror.flac">FLAC mirror</a>
        <a href="https://vgmdownloads.com/soundtracks/test-album/02-song-two.mp3">MP3</a>
      </div>`;
    case 'AC/DC: Best?':
      return `<div id="pageContent">
        <a href="https://vgmdownloads.com/soundtracks/test-album/acdc.mp3">MP3</a>
        <a href="https://vgmsite.com/soundtracks/test-album/acdc.flac">FLAC</a>
        <a href="${ALBUM}/${enc}.mp3">this page</a>
      </div>`;
    case 'No Flac Here':
      return `<div id="pageContent">
        <a href="https://vgmdownloads.com/soundtracks/test-album/04-no-flac-here.mp3">MP3</a>
      </div>`;
    case 'Trap Song':
      return `<div id="pageContent">
        <a href="${ALBUM}/${enc}.mp3">this page</a>
      </div>`;
    default:
      return `<div id="pageContent">
        <a href="https://vgmsite.com/soundtracks/test-album/long.flac">FLAC</a>
        <a href="https://vgmdownloads.com/soundtracks/test-album/long.mp3">MP3</a>
      </div>`;
  }
}

// direct CDN files: url -> ok:boolean (false = simulated network error every attempt)
const CDN_FILES = new Map([
  ['https://vgmsite.com/soundtracks/test-album/01-song-one.flac', true],
  ['https://vgmdownloads.com/soundtracks/test-album/01-song-one.mp3', true],
  ['https://vgmsite.com/soundtracks/test-album/02-song-two.flac', false], // dead mirror
  ['https://vgmtreasurechest.com/soundtracks/test-album/02-song-two-mirror.flac', true],
  ['https://vgmdownloads.com/soundtracks/test-album/02-song-two.mp3', true],
  ['https://vgmdownloads.com/soundtracks/test-album/acdc.mp3', true],
  ['https://vgmsite.com/soundtracks/test-album/acdc.flac', true],
  ['https://vgmdownloads.com/soundtracks/test-album/04-no-flac-here.mp3', true],
  ['https://vgmsite.com/soundtracks/test-album/long.flac', true],
  ['https://vgmdownloads.com/soundtracks/test-album/long.mp3', true],
]);

function makeGM() {
  return {
    xmlHttpRequest(req) {
      mock.xhrCalls.push({ url: req.url });
      setTimeout(() => {
        const page = TRACKS.find(t => trackPageUrl(t) === req.url);
        if (page) {
          if (page.dead) { req.onload && req.onload({ status: 404, response: 'not found' }); return; }
          req.onload && req.onload({ status: 200, response: trackPageHtml(page) });
          return;
        }
        const ok = CDN_FILES.get(req.url);
        if (ok === undefined) { req.onerror && req.onerror({ error: 'unrouted: ' + req.url }); return; }
        if (!ok) { req.onerror && req.onerror({ error: 'network error' }); return; }
        const size = 30 * 1024 * 1024;
        req.onprogress && req.onprogress({ loaded: Math.floor(size / 2), total: size, lengthComputable: true });
        req.onload && req.onload({ status: 200, response: { size, type: 'audio/flac', __blob: true } });
      }, 0);
    },
  };
}

class MockDOMParser {
  parseFromString(html) {
    let scopeHtml = html;
    const m = html.match(/<div id="pageContent">([\s\S]*?)<\/div>/);
    if (m) scopeHtml = m[1];
    const anchors = [];
    const re = /<a\s[^>]*href="([^"]*)"[^>]*>/g;
    let mm;
    while ((mm = re.exec(scopeHtml))) {
      const a = el('a');
      a.setAttribute('href', mm[1]);
      anchors.push(a);
    }
    const scope = { _anchors: anchors, querySelectorAll(sel) { return sel === 'a[href]' ? anchors : []; } };
    return {
      querySelector: s => (s === '#pageContent' && m ? scope : null),
      body: scope,
    };
  }
}

class URLShim extends URL {}
URLShim.createObjectURL = () => 'blob:mock-' + (++mock.blobCount);
URLShim.revokeObjectURL = () => {};

function makeLocalStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    _map: map,
  };
}

function buildSonglistAnchors() {
  // rows mirror the real khinsider layout (2026 fixtures): first cell is a
  // play-icon placeholder, the "1." track number lives in the SECOND cell
  const makeRow = (numText) => {
    const row = el('tr');
    row._cells = [{ textContent: '\u00a0 ' }, { textContent: numText }];
    return row;
  };
  const anchors = [];
  for (const t of TRACKS) {
    const a = el('a');
    a.setAttribute('href', `/game-soundtracks/album/test-album/${encodeURIComponent(t.name)}.mp3`);
    a.textContent = t.name;
    a._row = makeRow(t.num + '.');
    anchors.push(a);
  }
  // duplicate of Song One (same href) — must be deduped
  const dup = el('a');
  dup.setAttribute('href', `/game-soundtracks/album/test-album/${encodeURIComponent('Song One')}.mp3`);
  dup.textContent = 'Song One (duplicate)';
  dup._row = makeRow('99.');
  anchors.push(dup);
  // album index link — not a track page
  const albumLink = el('a');
  albumLink.setAttribute('href', '/game-soundtracks/album/test-album');
  albumLink.textContent = 'Album index';
  anchors.push(albumLink);
  // track URL with empty link text — must be skipped
  const empty = el('a');
  empty.setAttribute('href', `/game-soundtracks/album/test-album/${encodeURIComponent('Ghost')}.mp3`);
  empty.textContent = '';
  anchors.push(empty);
  return anchors;
}

function makeDocument(withTracks) {
  const doc = el('#document');
  doc.title = 'Test Album Download | KHInsider';
  doc.head = el('head');
  doc.documentElement = el('html');
  doc.body = el('body');
  const anchors = withTracks ? buildSonglistAnchors() : [];
  doc.querySelector = sel => {
    if (sel === '#songlist') {
      if (!doc._songlist) {
        doc._songlist = el('table');
        doc._songlist._anchors = anchors;
      }
      return doc._songlist;
    }
    return null;
  };
  doc.querySelectorAll = () => [];
  doc.getElementById = id => {
    if (!mock.elements.has(id)) mock.elements.set(id, el('div'));
    return mock.elements.get(id);
  };
  doc.createElement = tag => el(tag);
  // register id-bearing elements (like the panel) when they are appended to body
  const bodyAppend = doc.body.appendChild.bind(doc.body);
  doc.body.appendChild = c => {
    if (c && c.id && !mock.elements.has(c.id)) mock.elements.set(c.id, c);
    return bodyAppend(c);
  };
  return doc;
}

// ── scenario runner ──────────────────────────────────────────────────────────
async function runScenario(name, opts = {}) {
  scopeName.push(name);
  mock.downloads = [];
  mock.xhrCalls = [];
  mock.elements = new Map();
  mock.css = '';
  mock.blobCount = 0;

  const paced = !!opts.paced;
  const setTimeoutImpl = paced
    ? (fn, ms) => setTimeout(fn, Math.min(Number(ms) || 0, 50))
    : (fn, ms) => setTimeout(fn, 0);

  const doc = makeDocument(opts.withTracks !== false);
  const sandbox = {
    console,
    setTimeout: setTimeoutImpl,
    URL: URLShim,
    DOMParser: MockDOMParser,
    localStorage: makeLocalStorage(opts.settingsSeed),
    document: doc,
    window: { location: { href: ALBUM, pathname: '/game-soundtracks/album/test-album' } },
    location: { href: ALBUM, pathname: '/game-soundtracks/album/test-album' },
  };
  if (!opts.noGM) {
    sandbox.GM = makeGM();
    sandbox.GM_info = { script: { version: '2.1.1' } };
    sandbox.GM_addStyle = css => { mock.css = String(css || ''); };
  }

  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'KHInsider-FLAC-Downloader.user.js' });

  const panel = mock.elements.get('khi-flac-panel');
  const modeSel = mock.elements.get('khi-mode');
  const delayIn = mock.elements.get('khi-delay');
  const retriesIn = mock.elements.get('khi-retries');
  const numberedCb = mock.elements.get('khi-numbered');
  const btn = mock.elements.get('khi-btn');
  const statusEl = mock.elements.get('khi-flac-status');
  const subEl = mock.elements.get('khi-sub');
  const progBar = mock.elements.get('khi-progress-bar');
  const logEl = mock.elements.get('khi-log');

  assert(panel, 'panel element created');
  assert(doc.body.children.includes(panel), 'panel appended to body');
  const cssApplied = mock.css || (doc.head.children[0] && doc.head.children[0].textContent) || '';
  assertIncludes(cssApplied, '#khi-flac-panel', 'CSS injected (GM_addStyle or fallback)');

  if (modeSel) {
    if (opts.mode) modeSel.value = opts.mode;
    if (opts.delay !== undefined) delayIn.value = opts.delay;
    if (opts.retries !== undefined) retriesIn.value = opts.retries;
    if (opts.numbered !== undefined) numberedCb.checked = opts.numbered;
  }

  const waitDone = async (timeoutMs = 20000) => {
    const start = Date.now();
    for (;;) {
      await new Promise(r => setTimeout(r, 10));
      if (/^(done|stopped)\./.test(statusEl.textContent)) return;
      if (/unexpected error|no tracks found\.|GM\.xmlHttpRequest unavailable/.test(statusEl.textContent)) return;
      if (Date.now() - start > timeoutMs) {
        throw new Error('timeout waiting for completion; last status: ' + statusEl.textContent);
      }
    }
  };

  const clickStart = () => {
    if (!btn || !btn._listeners.click || !btn._listeners.click.length) {
      throw new Error('start button has no click listener');
    }
    btn._listeners.click[0]();
  };

  const result = {
    panel, modeSel, delayIn, retriesIn, numberedCb, btn, statusEl, subEl,
    progBar, logEl, clickStart, waitDone, sandbox, doc,
  };
  result.mock = mock;
  scopeName.pop();
  return result;
}

const callsTo = (m, url) => m.xhrCalls.filter(c => c.url === url).length;
const names = m => m.downloads.map(d => d.name);

// ═══════════════════════════════ SCENARIOS ═══════════════════════════════════

// S1 — default FLAC mode, one retry, no numbering
{
  const r = await runScenario('S1 flac mode', { mode: 'flac', delay: '600', retries: '1', numbered: false });
  const m = r.mock;
  r.clickStart();
  await r.waitDone();

  assertIncludes(r.subEl.textContent, 'v2.1.1', 'version shown in panel');
  assertIncludes(r.subEl.textContent, 'Test Album', 'album title shown in panel');

  const logText = r.logEl.children.map(c => c.textContent).join('\n');
  assertIncludes(logText, 'found 7 tracks', 'track count (dedupe + filters applied)');
  assertIncludes(logText, 'resolved 4/7 files', 'resolution summary');
  assertIncludes(logText, '- no flac — No Flac Here', 'skip line for album without flac');
  assertIncludes(logText, '- no flac — Trap Song', 'skip line for self-link-only page');
  assertIncludes(logText, '! resolve failed — Dead Link (HTTP 404)', 'failed resolve line');

  assertEq(m.downloads.length, 4, 'download count');
  assertEq(m.downloads[0].name, 'Song One.flac', 'first download name');
  assertEq(m.downloads[1].name, 'Song Two.flac', 'second download via working mirror');
  assertEq(m.downloads[2].name, 'AC_DC_ Best_.flac', 'Windows-illegal chars sanitized');
  assertEq(m.downloads[3].name.length, 185, 'filename length capped at 180 + ext');
  assert(m.downloads[3].name.startsWith('L'), 'long name truncated, prefix intact');
  assertEq(new Set(names(m)).size, m.downloads.length, 'no duplicate filenames');

  // request behaviour: retries + mirror failover
  const deadUrl = `${ALBUM}/${encodeURIComponent('Dead Link')}.mp3`;
  assertEq(callsTo(m, deadUrl), 2, 'resolve retried per retry setting (1 retry = 2 attempts)');
  assertEq(callsTo(m, 'https://vgmsite.com/soundtracks/test-album/02-song-two.flac'), 2,
    'dead first mirror retried, then skipped (protocol-relative URL normalized to https)');
  assertEq(callsTo(m, 'https://vgmtreasurechest.com/soundtracks/test-album/02-song-two-mirror.flac'), 1,
    'second mirror used once');
  assertEq(m.xhrCalls.length, 14, 'total request count (8 pages + 6 file attempts)');

  assertEq(r.statusEl.textContent, 'done. 4 downloaded, 2 without flac, 1 resolve failed, 0 download failed.',
    'final status line');
  assertEq(r.statusEl.className, 'good', 'status class good after success');
  assertEq(r.progBar.style.width, '100%', 'progress bar completes');
  assertEq(r.btn.textContent, 'start download', 'button restored after run');

  const persisted = JSON.parse(r.sandbox.localStorage.getItem('khiFlacDownloader.settings.v1'));
  assertEq(persisted.mode, 'flac', 'settings persisted: mode');
  assertEq(persisted.delay, 600, 'settings persisted: delay');
  assertEq(persisted.retries, 1, 'settings persisted: retries');
  assertEq(persisted.numbered, false, 'settings persisted: numbered');
}

// S2 — FLAC with MP3 fallback
{
  const r = await runScenario('S2 flac-mp3 mode', { mode: 'flac-mp3', delay: '600', retries: '1' });
  const m = r.mock;
  r.clickStart();
  await r.waitDone();

  assertEq(m.downloads.length, 5, 'download count with mp3 fallback');
  assert(m.downloads.some(d => d.name === 'No Flac Here.mp3'), 'mp3 fallback downloaded for flac-less track');
  const logText = r.logEl.children.map(c => c.textContent).join('\n');
  assert(!logText.includes('- no flac — No Flac Here'), 'no skip line for fallback track');
  assertIncludes(logText, '- no flac — Trap Song', 'trap page still skipped');
  assertEq(m.xhrCalls.length, 15, 'total request count (8 pages + 7 file attempts)');
  assertEq(r.statusEl.textContent, 'done. 5 downloaded, 1 without flac, 1 resolve failed, 0 download failed.',
    'final status line');
}

// S3 — MP3-only mode
{
  const r = await runScenario('S3 mp3 mode', { mode: 'mp3', delay: '600', retries: '1' });
  const m = r.mock;
  r.clickStart();
  await r.waitDone();

  assertEq(m.downloads.length, 5, 'mp3 mode download count');
  assert(m.downloads.every(d => d.name.endsWith('.mp3')), 'all files are .mp3');
  assert(!m.downloads.some(d => d.name.endsWith('.flac')), 'no flac downloaded');
  assertEq(callsTo(m, 'https://vgmsite.com/soundtracks/test-album/02-song-two.flac'), 0,
    'flac mirrors never requested in mp3 mode');
  assertEq(r.statusEl.textContent, 'done. 5 downloaded, 1 without mp3, 1 resolve failed, 0 download failed.',
    'final status line uses "without mp3"');
}

// S4 — numbered filenames
{
  const r = await runScenario('S4 numbered', { mode: 'flac', delay: '600', retries: '1', numbered: true });
  const m = r.mock;
  r.clickStart();
  await r.waitDone();

  assertEq(m.downloads[0].name, '01 - Song One.flac', 'numbered with row track number');
  assertEq(m.downloads[1].name, '02 - Song Two.flac', 'second numbered');
  assertEq(m.downloads[2].name, '03 - AC_DC_ Best_.flac', 'third numbered, sanitized');
  assertEq(m.downloads[3].name, '06 - ' + 'L'.repeat(180) + '.flac', 'long numbered uses songlist row number 06');
}

// S5 — settings restored from localStorage; mp3 + numbered + zero retries
{
  const seed = { 'khiFlacDownloader.settings.v1': JSON.stringify({ mode: 'mp3', delay: 1500, retries: 0, numbered: true }) };
  const r = await runScenario('S5 settings restore', { settingsSeed: seed });
  assertEq(r.modeSel.value, 'mp3', 'mode restored');
  assertEq(r.delayIn.value, '1500', 'delay restored');
  assertEq(r.retriesIn.value, '0', 'retries restored');
  assertEq(r.numberedCb.checked, true, 'numbered restored');

  const m = r.mock;
  r.clickStart();
  await r.waitDone();

  assertEq(m.downloads.length, 5, 'downloads with restored settings');
  assertEq(m.downloads[0].name, '01 - Song One.mp3', 'numbered mp3 from restored settings');
  const deadUrl = `${ALBUM}/${encodeURIComponent('Dead Link')}.mp3`;
  assertEq(callsTo(m, deadUrl), 1, 'zero retries respected (single attempt)');
  assertEq(m.xhrCalls.length, 12, 'total requests with zero retries (7 pages + 5 files)');
}

// S6 — input clamping
{
  const r = await runScenario('S6 clamping', { mode: 'flac', delay: '99999', retries: '-5' });
  r.clickStart();
  await r.waitDone();
  const persisted = JSON.parse(r.sandbox.localStorage.getItem('khiFlacDownloader.settings.v1'));
  assertEq(persisted.delay, 5000, 'delay clamped to max 5000');
  assertEq(persisted.retries, 0, 'retries clamped to min 0');
}

// S6b — non-numeric input falls back to defaults
{
  const r = await runScenario('S6b clamp defaults', { mode: 'flac', delay: 'abc', retries: '' });
  r.clickStart();
  await r.waitDone();
  const persisted = JSON.parse(r.sandbox.localStorage.getItem('khiFlacDownloader.settings.v1'));
  assertEq(persisted.delay, 600, 'non-numeric delay falls back to 600');
  assertEq(persisted.retries, 2, 'empty retries falls back to 2');
}

// S7 — stop button mid-run (paced timers so the run takes real time)
{
  const r = await runScenario('S7 stop button', { mode: 'flac', delay: '600', retries: '1', paced: true });
  const m = r.mock;
  r.clickStart();
  const start = Date.now();
  let clicked = false;
  while (Date.now() - start < 15000) {
    await new Promise(res => setTimeout(res, 5));
    if (m.downloads.length >= 1 && r.btn.textContent === 'stop') {
      r.btn._listeners.click[0](); // click "stop"
      clicked = true;
      break;
    }
    if (/^(done|stopped)\./.test(r.statusEl.textContent)) break;
  }
  assert(clicked, 'stop was clickable mid-run');
  await r.waitDone();
  assert(m.downloads.length >= 1 && m.downloads.length <= 4, `stopped after current file (${m.downloads.length} downloaded)`);
  assert(r.statusEl.textContent.startsWith('stopped.'), 'final status says stopped');
  assertEq(r.btn.textContent, 'start download', 'button restored after stop');
}

// S8 — closing the panel mid-run also stops the job
{
  const r = await runScenario('S8 close stops', { mode: 'flac', delay: '600', retries: '1', paced: true });
  const m = r.mock;
  r.clickStart();
  const start = Date.now();
  let closed = false;
  while (Date.now() - start < 15000) {
    await new Promise(res => setTimeout(res, 5));
    if (m.downloads.length >= 1 && r.btn.textContent === 'stop') {
      mock.elements.get('khi-close').onclick();
      closed = true;
      break;
    }
    if (/^(done|stopped)\./.test(r.statusEl.textContent)) break;
  }
  assert(closed, 'close was clickable mid-run');
  await r.waitDone();
  assert(r.statusEl.textContent.startsWith('stopped.'), 'close button stops the running job');
  const before = m.downloads.length;
  await new Promise(res => setTimeout(res, 300));
  assertEq(m.downloads.length, before, 'no further downloads after close');
}

// S9 — no tracks found
{
  const r = await runScenario('S9 no tracks', { withTracks: false });
  r.clickStart();
  await r.waitDone(2000);
  assertEq(r.statusEl.textContent, 'no tracks found. open a khinsider album page and try again.',
    'friendly error when songlist is missing');
  assertEq(r.statusEl.className, 'error', 'error class applied');
}

// S10 — userscript manager without GM.xmlHttpRequest / GM_addStyle (e.g. Greasemonkey 4)
{
  const r = await runScenario('S10 no GM APIs', { noGM: true });
  r.clickStart();
  await r.waitDone(2000);
  assertIncludes(r.statusEl.textContent, 'GM.xmlHttpRequest unavailable',
    'clear error when GM.xmlHttpRequest is missing');
  assertEq(r.statusEl.className, 'error', 'error class applied');
  assert(r.doc.head.children.length === 1, 'style fallback appended to head');
  assertIncludes(r.doc.head.children[0].textContent, '#khi-flac-panel', 'fallback style has panel CSS');
}

// ── summary ──────────────────────────────────────────────────────────────────
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
