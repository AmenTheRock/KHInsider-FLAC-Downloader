// ==UserScript==
// @name         KHInsider FLAC Downloader
// @namespace    https://github.com/AmenTheRock/KHInsider-FLAC-Downloader
// @version      2.1.4
// @description  One-click batch downloader for any KHInsider album page. Grabs every track in FLAC (MP3 fallback automatic), numbers files to keep album order, retries failures, hops between mirrors and shows live progress. Rate-limits itself so the site doesn't suffocate.
// @author       AmenTheRock
// @license      MIT
// @updateURL    https://raw.githubusercontent.com/AmenTheRock/KHInsider-FLAC-Downloader/main/KHInsider-FLAC-Downloader.user.js
// @downloadURL  https://raw.githubusercontent.com/AmenTheRock/KHInsider-FLAC-Downloader/main/KHInsider-FLAC-Downloader.user.js
// @homepageURL  https://github.com/AmenTheRock/KHInsider-FLAC-Downloader
// @supportURL   https://github.com/AmenTheRock/KHInsider-FLAC-Downloader/issues
// @icon         data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACPElEQVR4nO2XP4viYBDGH5MgCnopRBuxEdsI/jlBwoGCQZLWahtBi1h54OcQQbHS5iLcR7CwsPIaCxtNLVhoExsRQRTUay5LInFNsphrdiCEJDPz/Jj3zSTj8vv9N2hs/6OCV9q3P79014ST4kYaLrUC6oN7wlcBqDqEk+JaDVXTdRN+3pwS15oKQDzxe7lRnwnWbii7FfzvFfgC+AKwBGC2VVtp6aYB1KTPkpv1swRwn+xRcrN+lgGMmowZMTPNyfQSWO10Zv0tbUKzSa3AWn4NnyW3WilbfeCRiJ0Pku1GpIrdnz8FEIvFIMuy7iiVSu/36/W6IcTvt++QZRnNZlP3PBKJoNPpYDKZYDqdYjAYgCRJnY/h/0C/30e329WBPTKappHNZnG73ZDL5eD1enE8HuHz+SBJEo7HIyqVCvb7PcrlMkiSxOVyMa6AHeM4DhRFYTgcwuPxIJ/PAwAKhQJCoRB6vR6WyyW22y1arRbO57Mu3hBAFMX3JYjH4x8C8DyP0+mEdruN6/UKQRAAAOFwGACwXq8/jDcE6Pf7YBgGDMNgsVg8DA4Gg0in05jNZlAUBfP5HCzLgqZpbDYbHYglALNWLBZBEARYloUsy0gkEqAoChzHYTweQ1EUiKKIaDSKQCCARqMBt9ttH0C7NLVaDTzPY7fbIZVKgWEYZDIZHA4HCIKAw+GAarWK1WoFSZIwGo2QTCZ1GxD4Nxk5OZgA+kGI0Ao7ORuqmi7tdOwEgFYcuNsDTs6Gqv0FlNvvyqGvLcYAAAAASUVORK5CYII=
// @match        https://downloads.khinsider.com/game-soundtracks/album/*
// @connect      downloads.khinsider.com
// @connect      vgmtreasurechest.com
// @grant        GM.xmlHttpRequest
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM.info
// @grant        GM_info
// @run-at       document-end
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  // ── page guard: album index only, not individual track pages ────────────────
  // album index: /game-soundtracks/album/ALBUMNAME           (3 path segments)
  // track page:  /game-soundtracks/album/ALBUMNAME/Track.mp3  (4+ segments)
  const pathParts = ((window.location && window.location.pathname) || '').split('/').filter(Boolean);
  if (pathParts.length > 3) return;

  // ── userscript-manager adapters (Tampermonkey / Violentmonkey / Greasemonkey 4)
  const gmXhr =
    (typeof GM !== 'undefined' && GM && typeof GM.xmlHttpRequest === 'function')
      ? GM.xmlHttpRequest
      : (typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null);

  const gmInfo = (typeof GM_info !== 'undefined' && GM_info)
    ? GM_info
    : (typeof GM !== 'undefined' && GM && GM.info ? GM.info : null);
  const SCRIPT_VERSION = (gmInfo && gmInfo.script && gmInfo.script.version) || '';

  function addStyle(css) {
    if (typeof GM_addStyle === 'function') { GM_addStyle(css); return; }
    const el = document.createElement('style');
    el.textContent = css;
    (document.head || document.documentElement).appendChild(el);
  }

  // ── constants ───────────────────────────────────────────────────────────────
  const SETTINGS_KEY = 'khiFlacDownloader.settings.v1';
  const CRAWL_DELAY_MS = 250; // polite pause between track-page requests
  const FILENAME_MAX = 180;   // keeps the full path under Windows' 260-char limit
  const MODES = ['flac', 'flac-mp3', 'mp3'];

  // ── state ───────────────────────────────────────────────────────────────────
  let running = false;
  let stopRequested = false;

  // ── small helpers ───────────────────────────────────────────────────────────
  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  function politeDelay(base) {
    // ±25% jitter so batches don't hit the server in a metronome rhythm
    const j = Math.round(base * 0.25);
    return base + Math.floor(Math.random() * (2 * j + 1)) - j;
  }

  function clampInt(v, lo, hi, dflt) {
    const n = parseInt(v, 10);
    if (isNaN(n)) return dflt;
    return Math.min(hi, Math.max(lo, n));
  }

  function sanitizeFilename(name, maxLen) {
    let s = String(name).replace(/[\x00-\x1f\x7f]/g, ''); // control chars
    s = s.replace(/[\\/:*?"<>|]/g, '_');                   // Windows-illegal
    s = s.replace(/\s+/g, ' ').trim();
    s = s.replace(/[. ]+$/, '');                           // trailing dots/spaces (Windows)
    if (s.length > maxLen) s = s.slice(0, maxLen).replace(/[. ]+$/, '');
    return s || 'track';
  }

  function formatBytes(n) {
    if (typeof n !== 'number' || isNaN(n) || n < 0) return '?';
    if (n < 1024) return n + ' B';
    const units = ['KB', 'MB', 'GB'];
    let v = n, i = -1;
    do { v /= 1024; i++; } while (v >= 1024 && i < units.length - 1);
    return v.toFixed(1) + ' ' + units[i];
  }

  function loadSettings() {
    try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; }
    catch (_) { return {}; }
  }
  function saveSettings(s) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (_) { /* private mode */ }
  }

  function albumTitle() {
    let t = String((document && document.title) || '').trim();
    t = t.replace(/\s*\|\s*KHInsider[\s\S]*$/i, '');
    t = t.replace(/^Download\s+/i, '').replace(/\s+Download$/i, '').trim();
    if (t.length > 42) t = t.slice(0, 39) + '…';
    return t;
  }

  // ── UI ──────────────────────────────────────────────────────────────────────
  addStyle(`
    #khi-flac-panel {
      position: fixed; bottom: 20px; right: 20px; z-index: 99999;
      background: #0d0d0d; border: 1px solid #2a2a2a; border-radius: 3px;
      padding: 14px 16px; font-family: 'Courier New', monospace; font-size: 11px;
      color: #e0e0e0; width: 300px; box-shadow: 0 4px 20px rgba(0,0,0,0.6);
    }
    #khi-flac-panel h3 { margin: 0 0 4px 0; font-size: 12px; color: #ff4a6e; text-transform: uppercase; letter-spacing: 0.08em; }
    #khi-flac-panel .sub { color: #444; font-size: 10px; margin-bottom: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #khi-flac-status { color: #aaa; min-height: 14px; margin-bottom: 8px; word-break: break-word; }
    #khi-flac-status.good { color: #4eff91; }
    #khi-flac-status.error { color: #ff4a6e; }
    #khi-progress-wrap { background: #1a1a1a; border: 1px solid #222; border-radius: 2px; height: 4px; margin-bottom: 10px; overflow: hidden; display: none; }
    #khi-progress-bar { height: 100%; width: 0%; background: #ff4a6e; transition: width 0.2s; }
    #khi-log { background: #111; border: 1px solid #1f1f1f; border-radius: 2px; max-height: 120px; overflow-y: auto; padding: 6px 8px; font-size: 10px; margin-bottom: 10px; display: none; }
    #khi-log .e { color: #888; margin-bottom: 1px; }
    #khi-log .e.ok { color: #4eff91; }
    #khi-log .e.skip { color: #f5a623; }
    #khi-log .e.fail { color: #ff4a6e; }
    #khi-flac-panel .opts { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; color: #555; font-size: 10px; flex-wrap: wrap; }
    #khi-flac-panel select { background: #1a1a1a; border: 1px solid #2a2a2a; color: #e0e0e0; font-family: 'Courier New', monospace; font-size: 10px; padding: 2px; border-radius: 2px; max-width: 150px; }
    #khi-flac-panel input[type=number] { width: 46px; background: #1a1a1a; border: 1px solid #2a2a2a; color: #e0e0e0; font-family: 'Courier New', monospace; font-size: 10px; padding: 2px 4px; border-radius: 2px; }
    #khi-flac-panel label { display: flex; align-items: center; gap: 4px; cursor: pointer; user-select: none; }
    #khi-flac-panel input[type=checkbox] { accent-color: #ff4a6e; margin: 0; }
    #khi-btn { width: 100%; padding: 8px; background: #ff4a6e; color: #0d0d0d; border: none; border-radius: 2px; font-family: 'Courier New', monospace; font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.06em; cursor: pointer; }
    #khi-btn:hover { background: #ff2255; }
    #khi-close { position: absolute; top: 8px; right: 10px; cursor: pointer; color: #333; font-size: 14px; line-height: 1; font-family: monospace; }
    #khi-close:hover { color: #888; }
  `);

  const panel = document.createElement('div');
  panel.id = 'khi-flac-panel';
  panel.innerHTML = `
    <span id="khi-close" title="close — also stops a running job">✕</span>
    <h3>KHI FLAC DL</h3>
    <p class="sub" id="khi-sub"></p>
    <div id="khi-flac-status">idle.</div>
    <div id="khi-progress-wrap"><div id="khi-progress-bar"></div></div>
    <div id="khi-log"></div>
    <div class="opts">
      <label for="khi-mode">format</label>
      <select id="khi-mode">
        <option value="flac">flac only</option>
        <option value="flac-mp3">flac, mp3 fallback</option>
        <option value="mp3">mp3 only</option>
      </select>
    </div>
    <div class="opts">
      <label for="khi-delay">delay ms</label>
      <input id="khi-delay" type="number" value="600" min="100" max="5000" step="100"/>
      <label for="khi-retries">retries</label>
      <input id="khi-retries" type="number" value="2" min="0" max="5" step="1"/>
      <label for="khi-numbered" title="prefix filenames with track numbers"><input id="khi-numbered" type="checkbox"/> #</label>
    </div>
    <button id="khi-btn">start download</button>
  `;
  document.body.appendChild(panel);

  const $ = id => document.getElementById(id);
  const closeEl  = $('khi-close');
  const subEl    = $('khi-sub');
  const statusEl = $('khi-flac-status');
  const logEl    = $('khi-log');
  const progWrap = $('khi-progress-wrap');
  const progBar  = $('khi-progress-bar');
  const btn      = $('khi-btn');
  const delayIn  = $('khi-delay');
  const retriesIn = $('khi-retries');
  const numberedCb = $('khi-numbered');
  const modeSel  = $('khi-mode');

  closeEl.onclick = () => { if (running) stopRequested = true; panel.remove(); };

  // restore persisted settings, then remember new ones
  const savedSettings = loadSettings();
  modeSel.value = MODES.includes(savedSettings.mode) ? savedSettings.mode : 'flac';
  delayIn.value = String(clampInt(savedSettings.delay, 100, 5000, 600));
  retriesIn.value = String(clampInt(savedSettings.retries, 0, 5, 2));
  numberedCb.checked = !!savedSettings.numbered;

  function persist() {
    saveSettings({
      mode: modeSel.value,
      delay: clampInt(delayIn.value, 100, 5000, 600),
      retries: clampInt(retriesIn.value, 0, 5, 2),
      numbered: !!numberedCb.checked,
    });
  }
  [modeSel, delayIn, retriesIn, numberedCb].forEach(el => el.addEventListener('change', persist));

  const verPart = SCRIPT_VERSION ? 'v' + SCRIPT_VERSION + ' · ' : '';
  const albPart = albumTitle();
  subEl.textContent = verPart + (albPart ? albPart + ' · ' : '') + 'album page detected';

  function setStatus(msg, type) {
    statusEl.textContent = msg;
    statusEl.className = type || '';
  }
  function addLog(msg, type) {
    logEl.style.display = 'block';
    const d = document.createElement('div');
    d.className = 'e' + (type ? ' ' + type : '');
    d.textContent = msg;
    logEl.appendChild(d);
    logEl.scrollTop = logEl.scrollHeight;
  }
  function setProgress(val, max) {
    progWrap.style.display = 'block';
    progBar.style.width = Math.min(100, Math.round((val / Math.max(1, max)) * 100)) + '%';
  }

  // ── GM.xmlHttpRequest wrapped as a promise ──────────────────────────────────
  // bypasses CSP/redirect issues that plain fetch or GM_download hit on the CDNs
  function gmFetch(url, opts) {
    const o = opts || {};
    return new Promise((resolve, reject) => {
      if (typeof gmXhr !== 'function') { reject(new Error('GM.xmlHttpRequest unavailable')); return; }
      const req = {
        method: 'GET',
        url,
        responseType: o.responseType || 'text',
        timeout: o.timeoutMs || 30000,
        headers: { 'Referer': 'https://downloads.khinsider.com/' },
        onload: r => {
          if (r.status >= 200 && r.status < 400) resolve(r);
          else reject(new Error('HTTP ' + r.status));
        },
        onerror: () => reject(new Error('network error')),
        ontimeout: () => reject(new Error('timed out')),
      };
      if (o.onprogress) {
        req.onprogress = e => { try { o.onprogress(e); } catch (_) { /* UI only */ } };
      }
      gmXhr(req);
    });
  }

  async function fetchWithRetry(url, opts, attempts) {
    let lastErr = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (stopRequested) throw new Error('stopped');
      try {
        return await gmFetch(url, opts);
      } catch (err) {
        lastErr = err;
        if (attempt < attempts) await sleep(1200 * attempt); // linear backoff
      }
    }
    throw lastErr || new Error('request failed');
  }

  // ── collect tracks from the album page ──────────────────────────────────────
  // song name = link text (already decoded, human readable)
  // url = track subpage href (always ends in an audio extension on khinsider)
  function getTracks() {
    const list = document.querySelector('#songlist');
    if (!list) return [];
    const seen = new Set();
    const tracks = [];
    list.querySelectorAll('a[href]').forEach(a => {
      const href = (a.getAttribute('href') || '').trim();
      if (!href) return;
      let url;
      try { url = new URL(href, window.location.href).href; } catch (_) { return; }
      if (!/\/game-soundtracks\/album\/[^/]+\/[^/]+$/.test(url)) return; // track subpages only
      if (!/\.(mp3|flac|ogg|m4a|wav)$/i.test(url)) return;
      if (seen.has(url)) return;
      seen.add(url);
      const songName = (a.textContent || '').trim();
      if (!songName) return;
      // track number: khinsider rows start with a play-icon cell, the "1."
      // number lives in a later cell — scan until a pure numeric cell is found
      const row = typeof a.closest === 'function' ? a.closest('tr') : null;
      let trackNum = 0;
      if (row && typeof row.querySelectorAll === 'function') {
        const cells = row.querySelectorAll('td');
        for (let c = 0; c < cells.length; c++) {
          const m = String((cells[c] && cells[c].textContent) || '').trim().match(/^(\d+)\.?$/);
          if (m) { trackNum = parseInt(m[1], 10); break; }
        }
      }
      tracks.push({ url, songName, trackNum });
    });
    return tracks;
  }

  // ── visit a track subpage and extract direct CDN links ──────────────────────
  // picks every https FLAC/MP3 mirror, ignoring relative prev/next-song links
  // and links back to khinsider track pages themselves
  function pickCandidates(html) {
    let doc;
    try { doc = new DOMParser().parseFromString(html, 'text/html'); }
    catch (_) { return { flacs: [], mp3s: [] }; }
    const scope = doc.querySelector('#pageContent') || doc.body;
    const flacs = [], mp3s = [];
    if (!scope || typeof scope.querySelectorAll !== 'function') return { flacs, mp3s };
    scope.querySelectorAll('a[href]').forEach(a => {
      let h = (a.getAttribute('href') || '').trim();
      if (!h) return;
      if (h.startsWith('//')) h = 'https:' + h;
      if (!/^https?:\/\//i.test(h)) return;                 // relative links: prev/next song etc.
      if (h.includes('/game-soundtracks/album/')) return;   // links to track pages themselves
      const path = h.toLowerCase().split('?')[0].split('#')[0];
      if (path.endsWith('.flac')) flacs.push(h);
      else if (path.endsWith('.mp3')) mp3s.push(h);
    });
    return { flacs, mp3s };
  }

  async function resolveTrack(trackPageUrl, attempts) {
    const r = await fetchWithRetry(trackPageUrl, { responseType: 'text', timeoutMs: 30000 }, attempts);
    return pickCandidates(String(r.response == null ? '' : r.response));
  }

  function chooseUrls(cands, mode) {
    const flacList = cands.flacs.map(u => ({ url: u, kind: 'flac' }));
    const mp3List = cands.mp3s.map(u => ({ url: u, kind: 'mp3' }));
    if (mode === 'mp3') return mp3List;
    if (mode === 'flac-mp3') return flacList.concat(mp3List); // mirror chain ends in mp3 fallback
    return flacList;
  }

  function buildFilename(track, index, total, numbered, kind) {
    const ext = kind === 'mp3' ? '.mp3' : '.flac';
    let base = sanitizeFilename(track.songName, FILENAME_MAX);
    if (numbered) {
      const n = track.trackNum || (index + 1);
      const width = Math.max(2, String(total).length);
      base = String(n).padStart(width, '0') + ' - ' + base;
    }
    return base + ext;
  }

  // ── save a blob without any external library (replaces unpinned file-saver) ─
  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) { /* done */ } }, 60000);
  }

  // ── main job: phase 1 resolves every track page, phase 2 downloads ──────────
  async function runJob() {
    if (running) { stopRequested = true; setStatus('stopping after the current file…'); return; }
    if (typeof gmXhr !== 'function') {
      setStatus('GM.xmlHttpRequest unavailable — install Tampermonkey or Violentmonkey.', 'error');
      return;
    }

    const mode = modeSel.value;
    const delay = clampInt(delayIn.value, 100, 5000, 600);
    const retries = clampInt(retriesIn.value, 0, 5, 2);
    const numbered = !!numberedCb.checked;
    persist();

    const tracks = getTracks();
    if (!tracks.length) {
      setStatus('no tracks found. open a khinsider album page and try again.', 'error');
      return;
    }

    running = true;
    stopRequested = false;
    btn.textContent = 'stop';
    logEl.innerHTML = '';
    logEl.style.display = 'none';
    progWrap.style.display = 'none';
    progBar.style.width = '0%';

    const total = tracks.length;
    addLog(`found ${total} tracks`, 'ok');

    // phase 1 — resolve every track page to a chain of direct CDN urls
    const queue = [];
    const noFormat = [];
    const failedResolve = [];
    for (let i = 0; i < total && !stopRequested; i++) {
      setStatus(`[${i + 1}/${total}] resolving ${tracks[i].songName}`);
      setProgress(i, total);
      try {
        const cands = await resolveTrack(tracks[i].url, retries + 1);
        const candidates = chooseUrls(cands, mode);
        if (candidates.length) queue.push({ track: tracks[i], candidates });
        else noFormat.push(tracks[i].songName);
      } catch (err) {
        failedResolve.push(`${tracks[i].songName} (${err.message})`);
      }
      if (i < total - 1 && !stopRequested) await sleep(politeDelay(CRAWL_DELAY_MS));
    }

    if (!stopRequested) {
      const wanted = mode === 'mp3' ? 'mp3' : 'flac';
      noFormat.forEach(n => addLog(`- no ${wanted} — ${n}`, 'skip'));
      failedResolve.forEach(n => addLog(`! resolve failed — ${n}`, 'fail'));
    }

    // phase 2 — download, walking each mirror chain until one attempt succeeds
    let downloaded = 0, failedDownload = 0;
    if (!stopRequested && queue.length) {
      addLog(`resolved ${queue.length}/${total} files`, 'ok');
      for (let i = 0; i < queue.length && !stopRequested; i++) {
        const job = queue[i];
        const previewName = buildFilename(job.track, i, queue.length, numbered, job.candidates[0].kind);
        setStatus(`[${i + 1}/${queue.length}] ${previewName}`);
        setProgress(i, queue.length);
        let finalName = null, lastErr = null;
        for (const cand of job.candidates) {
          if (stopRequested) break;
          try {
            const r = await fetchWithRetry(cand.url, {
              responseType: 'blob',
              timeoutMs: 300000,
              onprogress: e => {
                if (running && !stopRequested && e && e.total && e.lengthComputable !== false) {
                  setStatus(`[${i + 1}/${queue.length}] ${previewName} — ${formatBytes(e.loaded)} / ${formatBytes(e.total)}`);
                }
              },
            }, retries + 1);
            finalName = buildFilename(job.track, i, queue.length, numbered, cand.kind);
            saveBlob(r.response, finalName);
            break;
          } catch (err) {
            if (stopRequested) break;
            lastErr = err;
          }
        }
        if (finalName) { addLog(`↓ ${finalName}`, 'ok'); downloaded++; }
        else if (!stopRequested) {
          addLog(`! ${previewName}: ${lastErr ? lastErr.message : 'all mirrors failed'}`, 'fail');
          failedDownload++;
        }
        if (i < queue.length - 1 && !stopRequested) await sleep(politeDelay(delay));
      }
    }

    if (queue.length) setProgress(queue.length, queue.length);
    running = false;
    btn.textContent = 'start download';
    const wanted = mode === 'mp3' ? 'mp3' : 'flac';
    const verb = stopRequested ? 'stopped' : 'done';
    setStatus(
      `${verb}. ${downloaded} downloaded, ${noFormat.length} without ${wanted}, ${failedResolve.length} resolve failed, ${failedDownload} download failed.`,
      downloaded > 0 ? 'good' : (stopRequested ? '' : 'error')
    );
  }

  btn.addEventListener('click', () => {
    runJob().catch(err => {
      running = false;
      stopRequested = false;
      btn.textContent = 'start download';
      setStatus('unexpected error: ' + (err && err.message ? err.message : err), 'error');
    });
  });

})();
