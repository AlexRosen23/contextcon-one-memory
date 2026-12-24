# Submission assets

What was uploaded to HackerEarth for ContextCon theme 01, and how each piece was produced.

| File | What it is |
|---|---|
| `ContextCon_OneMemory_Presentation.pdf` | The 10-slide presentation. Rendered from `deck.html` with headless Chrome. |
| `ContextCon_OneMemory_demo.mp4` | The demo video, 3 min 37 s, 1280×720. Built by `make_video.py`. |
| `deck.html` | Source of the presentation. |
| `make_video.py` | Builds the video. Renders each scene with headless Chrome, stitches with ffmpeg. |

## About the video

**It has no narration.** Every scene carries on-screen captions instead. That is a deliberate
trade — a silent video is weaker as a pitch — but it keeps the video reproducible by anyone who
clones this repository, which the rest of the entry is also built around.

**Nothing in it is re-enacted.** The terminal panes quote output committed under
`bench/runs/cross-agent/`, and the caption on each of those scenes names the file it came from.

**The numbers are read from the data, not typed in.** `make_video.py` loads
`bench/runs/cross-agent/summary.json` at build time and derives the marker table and the
3-of-5 / 1-of-5 verdict from it. If a future run changes the result, the video changes with it;
the figures cannot drift out of step with the evidence the way hand-written slides do.

One thing the script does deliberately: a marker found in the *control* is rendered as
`found — reinvented` in amber, not as a green success. A hit with no datapack is not a win for
this entry, and colouring it green would have read as one at a glance.

## Rebuilding

```bash
python3 submission/make_video.py                    # -> ContextCon_OneMemory_demo.mp4
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless --no-pdf-header-footer \
  --print-to-pdf=submission/ContextCon_OneMemory_Presentation.pdf \
  "file://$PWD/submission/deck.html"
```

Needs `ffmpeg` and Google Chrome. Intermediate frames land in `submission/frames/`, which is
gitignored.
