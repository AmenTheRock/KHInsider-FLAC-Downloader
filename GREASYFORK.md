# Publishing on Greasy Fork

Greasy Fork is the recommended install source for users: it hosts the code, gives a
one-click install button, and pushes updates automatically whenever `@version`
increases. This guide covers publishing and updating the listing.

## One-time setup: publish the listing

1. Create/sign in to an account on [greasyfork.org](https://greasyfork.org).
2. Click **Post a new script** (or go to your control panel → *Post a new script*).
3. Paste the **full contents** of `KHInsider-FLAC-Downloader.user.js` into the code
   box. Greasy Fork reads the metadata block to fill in name, version and
   description, and it hosts that exact code — it must byte-match the repo file.
4. Set the language to English (the script's UI and docs are English).
5. Leave "Only visible to logged-in users" unchecked — the script is public.
6. Submit. The listing URL becomes the official install link; mention it in
   `README.md` (Installation → From Greasy Fork) once it exists.

## Metadata compliance checklist

Greasy Fork reviews scripts against its code rules. This script complies:

- [x] `@license MIT` present (required).
- [x] No `@require` / `@resource` — nothing to whitelist, no external code at all.
- [x] No obfuscation or minification — the file is hand-readable.
- [x] `@connect` lists only domains the script actually contacts:
      `downloads.khinsider.com` (track pages) and `vgmtreasurechest.com` (audio
      CDN — suffix matching also covers its rotating subdomains). Verified live
      2026-12-20; the retired `vgmsite.com` / `vgmdownloads.com` were removed.
      Never add a domain "just in case".
- [x] No analytics, tracking, telemetry or ads.
- [x] No `@antifeature` declarations needed (no monetization).
- [x] `@icon` is a small data URI. If the validator ever rejects it, replace it with
      the raw GitHub URL of `icon.svg`:
      `https://raw.githubusercontent.com/AmenTheRock/KHInsider-FLAC-Downloader/main/icon.svg`
- [x] `@namespace` / `@homepageURL` point at this repo, so the listing stays linked
      to its source.
- [x] `@updateURL` / `@downloadURL` point at the GitHub raw file so users who
      install from the repo auto-update. Greasy Fork replaces those URLs for
      installs made from its own listing, so the two sources never conflict.

## Listing text

Keep the Greasy Fork description user-oriented (copy from `README.md`: features,
usage, troubleshooting). Avoid build/process talk — that belongs in `MAINTAINERS.md`.

Suggested short description:

> Batch-download soundtracks from a KHInsider album page: FLAC with optional MP3
> fallback, live progress, retries, mirror failover and polite rate limiting.

## Updating the listing

1. Bump `@version` in the repo file first (semver, see `MAINTAINERS.md`).
2. Open your Greasy Fork control panel → *Manage scripts* → this script → **Edit
   code**, paste the updated file, save.
3. Greasy Fork only notifies installed users when the version number increases —
   never publish without a bump.
4. Keep the GitHub release (tag `vX.Y.Z` + notes + attached `.user.js`) and the
   `README.md` version history in sync with what you published.

## Handling feedback

- Greasy Fork shows a **Feedback** tab per listing; GitHub Issues mirrors it as the
  second inbox. Triage both.
- For bug reports: reproduce on a real album page, then check `tests/test-harness.mjs`
  (`node tests/test-harness.mjs`) and add a scenario that captures the bug before
  fixing it.
- Never ask users to install "debug versions" from outside Greasy Fork or GitHub
  Releases — point them at the next proper release instead.
