# Maintainers

This document is for people who maintain, review or release the script. If you just
want to install and use it, read [README.md](README.md) instead.

## Repository layout

| File | Purpose |
| --- | --- |
| `KHInsider-FLAC-Downloader.user.js` | The entire product: a single-file userscript, no build step. |
| `tests/test-harness.mjs` | Offline end-to-end tests (mock DOM + mock `GM.xmlHttpRequest`). |
| `README.md` | User-facing documentation. Keep it free of maintainer/build talk. |
| `GREASYFORK.md` | How to publish and update the listing on Greasy Fork. |
| `LICENSE` | MIT. |
| `icon.svg` | Vector version of the icon, shown as the README logo (the script itself embeds a PNG data URI). |

## Principles

- **Single file, readable, no minification** — Greasy Fork rejects obfuscated code,
  and users install exactly this file.
- **No external `@require`** — the file is fully self-contained (the inline
  `saveBlob` replaced the old unpinned `unpkg.com/file-saver` dependency). If a
  dependency is ever truly needed, pin an exact version from a Greasy Fork-approved
  CDN and justify it in the PR.
- **Keep `@connect` minimal** — add a domain only when track pages actually link to
  it. Current list: `downloads.khinsider.com` (track pages) and
  `vgmtreasurechest.com` (audio CDN — suffix matching also covers its rotating
  subdomains like `jetta.`, `lambda.`, `nu.`, `eta.`). The former CDNs
  `vgmsite.com` (server repurposed) and `vgmdownloads.com` (nameservers dead) were
  removed in 2.1.1 after live verification; see the live-site status section.
- **Prefix every DOM id/class with `khi-`** so the panel never collides with the page.

## Code map

The script is one IIFE, ordered top to bottom:

1. **Page guard** — bails out on track pages (`/album/X/Y.mp3` has 4+ path segments).
2. **Manager adapters** — `gmXhr` resolves `GM.xmlHttpRequest` or `GM_xmlhttpRequest`;
   `gmInfo` resolves `GM_info`/`GM.info`; `addStyle` falls back to a `<style>` element
   when `GM_addStyle` is missing (Greasemonkey 4).
3. **Helpers** — `sleep`, `politeDelay` (±25% jitter), `clampInt`,
   `sanitizeFilename` (control chars, Windows-illegal set, trailing dots/spaces,
   180-char cap), `formatBytes`.
4. **Settings** — JSON blob in `localStorage` under `khiFlacDownloader.settings.v1`.
5. **UI** — injected panel + CSS; settings restored into the inputs; `persist()` on
   every `change` event.
6. **Network** — `gmFetch` (promise wrapper with timeout + `onprogress`) and
   `fetchWithRetry` (linear backoff, respects `stopRequested`).
7. **Scraping** — `getTracks` (anchors in `#songlist`, deduped; the track number
   is scanned across the row's cells because khinsider puts a play-icon cell
   before the numbered cell), `pickCandidates` (direct CDN links on a track page;
   skips relative prev/next links and absolute `/game-soundtracks/album/` links),
   `chooseUrls` (mode logic, returns an ordered mirror chain).
8. **`runJob`** — phase 1 resolves every track page (fixed 250 ms crawl delay),
   phase 2 downloads each chain until one mirror succeeds (user-configured delay).

## Live-site status (verified 2026-12-20)

Checked against the real site and current third-party captures
(`mscrnt/soundtrack-manager` fixtures captured 2026-11-09, CSS dated 2025-11-10):

| What | Status |
| --- | --- |
| Album page structure | `table#songlist`, header row `# / Song Name / MP3 / FLAC`, footer `#songlist_footer`. Track hrefs are **double-encoded** (`%2520`), always `.mp3` track pages, several anchors per row share one href (dedupe handles it) |
| Track page structure | `#pageContent` with `<a href="https://vgmtreasurechest.com/…"><span class="songDownloadLink">Click here to download as MP3/FLAC</span></a> (size in MB follows); `<audio src>` carries the same URL but is not an anchor |
| Audio CDN | `vgmtreasurechest.com` (Cloudflare) + rotating greek-letter subdomains; live range GET returned HTTP 200/206, `audio/mpeg`, `Accept-Ranges: bytes`, FLAC magic bytes `fLaC`, no Referer needed |
| Legacy CDNs | `vgmsite.com` apex now serves a Plesk default page and its `kappa.`/`epsilon.` subdomains are NXDOMAIN; `vgmdownloads.com` nameservers SERVFAIL — both removed from `@connect` |
| Bot protection | `downloads.khinsider.com` HTML pages sit behind a Cloudflare managed challenge. curl, headless Chromium and stealth-Patch attempts all get 403 from datacenter IPs; a normal user browser loads pages fine (verified by third-party captures). CDNs are NOT challenge-protected |

Consequence for testing: offline harness mocks the DOM; for live QA use a real
browser profile (see manual QA below). The scraper selectors were validated
against real 2026 fixtures, so a harness failure almost certainly means a real
markup change.

## Development loop

```bash
node --check KHInsider-FLAC-Downloader.user.js   # syntax
node tests/test-harness.mjs                      # offline e2e suite
```

Manual QA before any release:

1. Install the edited file in Tampermonkey (drag it into the dashboard or install
   from its file URL).
2. Open a small album and run each of the three modes end to end.
3. Open the browser Network tab and confirm only `@connect` domains are contacted.
4. Test **stop** and **close-panel** mid-run on a large album.
5. Verify a download survives a devtools "offline" toggle → it should retry, then
   fail gracefully and let the batch continue.

## The test harness

`tests/test-harness.mjs` runs the userscript in a Node `vm` sandbox with:

- a minimal mock DOM (elements, `getElementById` auto-registration, songlist anchors),
- a mock `GM.xmlHttpRequest` with routing tables for track pages and CDN files,
  including a dead mirror, a 404 page and a self-link-only trap page,
- a `DOMParser` mock that extracts anchors by regex,
- a `URL` shim with `createObjectURL`/`revokeObjectURL`,
- two timing modes: instant (default) and paced (capped at 50 ms) for stop tests.

Each scenario is a fresh sandbox; assertions cover filenames, request counts, log
lines, progress, settings persistence and cancellation. To add a scenario, copy an
existing block, adjust the routing tables, and assert on `r.mock` /
`r.statusEl.textContent`.

## Release process

1. Bump `@version` (semver: patch = fixes, minor = features, major = breaking UI or
   metadata changes).
2. If the `.user.js` file was renamed or the default branch changed, update the
   `@updateURL` / `@downloadURL` URLs in the metadata block — GitHub installs get
   their auto-updates from those raw URLs.
3. Run the harness and the manual QA checklist above.
4. Update the version history in `README.md` (user-visible changes only).
5. Commit, tag `vX.Y.Z`, and publish a GitHub Release with notes; attach the
   `.user.js` file to the release.
6. Sync the Greasy Fork listing — see [GREASYFORK.md](GREASYFORK.md). The listing
   code must byte-match the repo file.
7. If the icon changes: regenerate the 32×32 PNG, base64 it, and update the `@icon`
   data URI in the metadata block, plus `icon.svg` in the repo.

## Review checklist for PRs

- [ ] Metadata block valid; `@connect` changes justified
- [ ] `@updateURL` / `@downloadURL` still point at the correct raw path (renames
      or branch changes silently break auto-update for GitHub installs)
- [ ] No new external code without a pinned, whitelisted source
- [ ] Filename sanitization still Windows-safe (no `\ / : * ? " < > |`, no trailing
      dots/spaces, ≤ 180 chars before extension)
- [ ] Stop/cancel remains responsive (checked at least once per track iteration)
- [ ] New requests only go to `@connect` domains
- [ ] Harness passes and a scenario covers the changed behaviour
- [ ] No writes to the page DOM outside the `khi-` prefixed panel

## Known risks

- **Markup changes** on khinsider break scraping — `getTracks` and `pickCandidates`
  selectors are the first suspects when "no tracks found" reports spike.
- **Rate limiting** (HTTP 403/429 or empty pages) — advise users to raise the delay;
  never remove the inter-request delays.
- **CDN domain changes** — new mirror domains require a `@connect` addition; watch
  for "network error" clusters on otherwise-valid links. The audio CDN already
  rotates subdomains (`jetta.`, `lambda.`, `nu.`, `eta.` …), which `@connect
  vgmtreasurechest.com` covers by suffix matching. Re-check the live-site status
  table above when reports spike.
- **Manager quirks** — keep both the `GM.*` and `GM_*` adapters; test on Tampermonkey
  and one other manager before releases.
