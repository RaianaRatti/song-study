# Tab Audio Relay

A browser extension that links two tabs. Mark one as **Primary** and one as **Secondary**. When the primary tab's audio stops, the secondary tab resumes right where it left off. When the primary starts playing again, the secondary pauses.

Useful for things like keeping a podcast paused while background music resumes automatically, or vice versa, without touching either tab manually.

## Live demo

*Coming soon*

## Features

- Works with any tab using standard `<audio>` or `<video>` elements, including YouTube, Spotify Web, podcast players, and most streaming sites.
- Resumes playback from the exact position it was paused at, not from the beginning.
- Simple toggle switches in the popup, no need to keep the tab focused.
- A short debounce (400 ms) prevents flicker when seeking or buffering in the primary tab.
- Runs entirely locally. No data leaves your machine.

## How it works

A content script watches for play and pause events in each tab and reports state to a background script. When the primary tab's audio stops, the background script tells the secondary tab to resume. When the primary starts again, it tells the secondary tab to pause. Because `pause()` does not reset playback position, resuming continues from the same spot.

## Installation

### For end users (once published)

Install directly from Firefox Add-ons:

**[Get Tab Audio Relay on Firefox Add-ons](https://addons.mozilla.org/firefox/addon/pause-n-play/)** *(link will go live after the listing is approved, see Publishing below)*

Click **Add to Firefox** and you're done. No terminal, no files to download manually.

### For developers: temporary install

1. Build the extension:
   ```bash
   npm install
   npm run build
   ```
2. Go to `about:debugging#/runtime/this-firefox` in Firefox.
3. Click **Load Temporary Add-on** and select `dist/firefox/manifest.json`.

This version is cleared when Firefox restarts. Reload it from the same page after each `npm run build`.

### Chrome / Chromium-based browsers

```bash
npm install
npm run build
```

Go to `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/chrome`.

## Usage

1. Click the extension icon to open the popup.
2. Find your two tabs in the list. The green dot means a tab is currently playing audio.
3. Toggle a tab's **Primary** switch on. Toggle the other tab's **Secondary** switch on.
4. Play audio in both tabs.
5. Pause the primary tab. The secondary tab resumes automatically.
6. Resume the primary tab. The secondary tab pauses again.

Turning a switch on for a tab automatically turns off that role on any other tab, so only one tab can be Primary and only one can be Secondary at a time.

## Limitations

- Sites that generate sound purely through the Web Audio API without an `<audio>` or `<video>` element cannot be controlled with position preserved.
- Autoplay restrictions can occasionally block the resume call if the secondary tab has not been interacted with recently. If this happens, the popup shows an error.
- Only one primary and one secondary tab are supported at a time in this version.

## Development

```bash
npm install
npm run dev:firefox   # builds and launches Firefox with the extension loaded
```

See `PLAN.md` for the full build design and file structure.

## Publishing to Firefox Add-ons (for maintainers)

This makes the extension publicly installable by anyone with one click, instead of requiring a manually shared `.xpi` file.

1. **Create a developer account** at [addons.mozilla.org](https://addons.mozilla.org) if you don't already have one.

2. **Build the package:**
   ```bash
   npm run package:firefox
   ```
   This produces `dist/artifacts/tab-audio-relay-firefox.zip`.

3. **Submit through the AMO dashboard** (not the CLI signing command). Go to **Submit a New Add-on**, choose **On this site** (the listed channel), and upload the zip from step 2.

4. **Fill out the listing:**
   - Name, summary, and a longer description
   - Up to 2 categories (for example, Tabs, and Photos, Music & Videos)
   - An icon and at least one screenshot
   - A support email
   - A license
   - A privacy policy, only required if data leaves the user's device. This extension makes no network calls, so state that explicitly in the reviewer notes rather than leaving it blank.

5. **In "Notes for Reviewers,"** explain why the extension requests `<all_urls>` host permissions: it needs to detect and control audio elements on whichever tabs the user selects as Primary or Secondary, which can be any site. This context speeds up manual review, since broad host permissions usually trigger one.

6. **Wait for review.** Automated validation typically completes within about 30 minutes. Because of the host permissions, expect a manual review pass as well, which can take longer, sometimes a few days.

7. **Once approved**, the extension gets a permanent public page on addons.mozilla.org. Update the link at the top of this README's Installation section once that page is live.

Note: Mozilla's automated linter rejects add-on names containing "Firefox" or "Mozilla," so keep the name as "Tab Audio Relay."

## License

Personal project, no license specified.