<div align="center">
  <img src="icon.svg" alt="KHInsider FLAC Downloader logo" width="112" />
  <img src="mascot.svg" alt="KHInsider Insider mascot" width="112" />
  <h1>KHInsider FLAC Downloader</h1>
  <p><strong>One-click batch downloads of FLAC (or MP3) soundtracks from KHInsider album pages.</strong></p>
  <p>
    <a href="https://greasyfork.org/en/scripts/612043-khinsider-flac-downloader">Install from Greasy Fork</a>
    &middot;
    <a href="https://raw.githubusercontent.com/AmenTheRock/KHInsider-FLAC-Downloader/main/KHInsider-FLAC-Downloader.user.js">Install from GitHub</a>
    &middot;
    <a href="https://github.com/AmenTheRock/KHInsider-FLAC-Downloader/issues">Report a problem</a>
  </p>
  <p>
    <a href="https://greasyfork.org/en/scripts/612043-khinsider-flac-downloader"><img src="https://img.shields.io/greasyfork/v/612043" alt="Greasy Fork version" /></a>
    <a href="https://greasyfork.org/en/scripts/612043-khinsider-flac-downloader"><img src="https://img.shields.io/greasyfork/dt/612043" alt="Greasy Fork installs" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License" /></a>
  </p>
</div>

A userscript that adds a one-click batch downloader to every album page on
[downloads.khinsider.com](https://downloads.khinsider.com). Open an album, press one
button, and every track lands in your browser's download folder: FLAC where the site
offers it, with an optional automatic MP3 fallback.

## Features

- One-click batch download of every track on an album page
- Three formats: **flac only**, **flac with mp3 fallback**, or **mp3 only**
- Automatic retries and CDN mirror failover when a download fails
- Live per-file progress in megabytes, plus an overall progress bar
- Adjustable delay between downloads (with random jitter) to stay gentle on the site
- Optional numbered filenames (`01 - Song.flac`) to preserve album order
- Windows-safe file names: illegal characters replaced, length capped
- Settings remembered between visits
- Works with Tampermonkey, Violentmonkey and Greasemonkey

## Requirements

- A modern browser: Chrome, Edge, Firefox, Opera, Brave, Vivaldi, etc.
- A userscript manager extension:
  - [Tampermonkey](https://www.tampermonkey.net/) (recommended)
  - [Violentmonkey](https://violentmonkey.github.io/)
  - [Greasemonkey](https://www.greasemonkey.dev/) (Firefox)

## Installation

Pick a source. The script is identical either way.

### From Greasy Fork (recommended)

Open the [Greasy Fork script page](https://greasyfork.org/en/scripts/612043-khinsider-flac-downloader)
and click the green Install button. The listing is kept in sync with this repository.

### From GitHub

1. Install a userscript manager (see above).
2. Open this link:
   <https://raw.githubusercontent.com/AmenTheRock/KHInsider-FLAC-Downloader/main/KHInsider-FLAC-Downloader.user.js>
3. Your userscript manager opens an install page. Confirm it.

## Updates

Installs from GitHub update themselves: the script declares its raw GitHub location
in its metadata block, so Tampermonkey, Violentmonkey and Greasemonkey check
`raw.githubusercontent.com` for a newer version on their own schedule and offer a
one-click update. To force a check right away, run your manager's update action
(Tampermonkey: dashboard, Utilities tab, *Check for userscript updates*).

Installs from Greasy Fork update through Greasy Fork itself. If you installed an
earlier release by pasting the code into the editor, run the update check once; from
version 2.1.2 on, updates are found automatically.

## Usage

1. Open any album page on `downloads.khinsider.com`, the page that lists the songs
   of an album.
2. A small dark panel titled **KHI FLAC DL** appears in the bottom-right corner.
3. Pick your options:
   - **format**: `flac only` skips tracks without a FLAC version; `flac, mp3 fallback`
     downloads the MP3 for those tracks instead; `mp3 only` grabs MP3 everywhere.
   - **delay ms**: pause between downloads. 600 is a good default; raise it for huge
     albums if you see errors.
   - **retries**: extra attempts per file (and per mirror) when a request fails.
   - **#**: prefix filenames with their track number so albums stay in order.
4. Click **start download**. The button becomes **stop**, click it any time to stop
   after the current file. Closing the panel also stops the job.

## Where are my files?

Files are saved like any normal download: to your browser's default download folder
(or wherever it asks, if you enabled "ask where to save"). FLAC tracks are typically
20–60 MB each, so plan disk space for big albums. If two tracks share a name, your
browser appends `(1)`, `(2)`…; enable the **#** option to avoid that entirely.

## Troubleshooting

- **The panel doesn't appear**: you are on an individual track page (the URL ends
  with a song name). Go back to the album page that lists all songs.
- **"no tracks found"**: the page layout may have changed or the song list hasn't
  loaded. Reload the page and try again.
- **Many "no flac" lines in the log**: that album simply has no FLAC files. Switch
  the format to `flac, mp3 fallback` or `mp3 only`.
- **"resolve failed (HTTP 403/404/timed out)"**: the site is throttling you or a
  page is missing. Raise the delay, wait a few minutes, and retry.
- **Downloads stall or fail with "network error"**: the userscript manager may ask
  for permission to talk to the download server (`vgmtreasurechest.com`). Allow
  cross-origin requests for this script when prompted.
- **Files stop mid-batch**: check the panel log; failed files are listed at the end
  and you can simply run the album again (already-saved files will be suffixed by the
  browser rather than re-downloaded silently).

## FAQ

- **Does every album have FLAC?** No. KHInsider offers FLAC only for some albums;
  MP3 (320 kbps) is always available. That's exactly what the fallback mode is for.
- **Can I choose the save folder per download?** The script saves through the normal
  browser download flow, so set your browser's download behaviour (folder or
  "ask each time") in its settings.
- **Why is there a delay between downloads?** It keeps request volume polite so the
  site doesn't throttle you or break for everyone else.
- **Is this allowed?** The script only automates links the site already gives you.
  Soundtracks on KHInsider are copyrighted by their owners; download for personal
  use and respect the site's terms.

## Feedback and problems

Please report broken albums, errors or ideas on the
[issue tracker](https://github.com/AmenTheRock/KHInsider-FLAC-Downloader/issues).
Include the album URL and the panel log contents; it makes bugs much easier to find.

## Version history

- **2.1.3** — Greasy Fork listing linked directly from the README; friendlier script
  description for the listing.
- **2.1.2** — installs from GitHub now auto-update: the script declares its raw
  GitHub location so userscript managers can check for and deliver new versions.
- **2.1.1** — track numbers are now read from the real song-list row layout
  (khinsider puts the play-icon cell first), and the script only asks your
  userscript manager for the domains the site actually uses today.
- **2.1.0** — MP3 fallback mode, retries with mirror failover, stop button, live MB
  progress, numbered filenames, saved settings, sturdier track detection and safer
  file names; no longer depends on an external file-saver library.
- **2.0.0** — first panel UI with batch FLAC downloads and an adjustable delay.

## License

[MIT](LICENSE), free to use, modify and share.
