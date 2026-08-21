# Pause 'n Play

A browser extension that links two tabs. Mark one as **Primary** and one as **Secondary**. When the primary tab's audio stops, the secondary tab resumes right where it left off. When the primary starts playing again, the secondary pauses.

Useful for things like keeping a podcast paused while background music resumes automatically, or vice versa, without touching either tab manually.

## Table of Contents

- [Demo](#demo)
- [Features](#features)
- [How it works](#how-it-works)
- [Installation](#installation)
- [Usage](#usage)
- [Limitations](#limitations)
- [Development](#development)
- [License](#license)

## Demo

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

1. Get the code and build it:
   ```bash
   git clone https://github.com/RaianaRatti/pause-n-play.git
   cd pause-n-play
   npm install
   npm run build
   ```
2. Load the unpacked extension:
   - **Firefox**: go to `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `dist/firefox/manifest.json`. This is cleared on restart, so reload it after each `npm run build`.
   - **Chrome / Chromium-based browsers**: go to `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/chrome`.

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

## License

Personal project, no license specified.
