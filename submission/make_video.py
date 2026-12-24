#!/usr/bin/env python3
"""Build the ContextCon demo video from real, committed run output.

Run it from anywhere:  python3 submission/make_video.py

Renders each scene as HTML -> PNG with headless Chrome, then stitches them with ffmpeg.
No narration: every scene carries on-screen captions. Nothing here is re-enacted; the
terminal panes quote text committed under bench/runs/cross-agent/.
"""
import html
import json
import pathlib
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parent  # this script lives in <repo>/submission/
FRAMES = HERE / "frames"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

SUMMARY = json.loads((REPO / "bench/runs/cross-agent/summary.json").read_text())
VERDICT = SUMMARY["verdict"]
B_FOUND = SUMMARY["acts"]["b"]["markers_found"]
CTRL_FOUND = SUMMARY["acts"]["control"]["markers_found"]
MARKERS = SUMMARY["acts"]["a"]["markers"]

CSS = """
* { box-sizing: border-box; margin: 0; padding: 0; }
body { width: 1280px; height: 720px; font-family: -apple-system, "Helvetica Neue", Arial, sans-serif;
       background: #0b0f14; color: #e8eef5; overflow: hidden; }
.wrap { width: 1280px; height: 720px; padding: 54px 66px 92px; display: flex; flex-direction: column; }
.kick { font-size: 17px; letter-spacing: .16em; text-transform: uppercase; color: #8b7cf6;
        font-weight: 700; margin-bottom: 16px; }
h1 { font-size: 62px; line-height: 1.05; letter-spacing: -.025em; font-weight: 800; }
h2 { font-size: 40px; line-height: 1.12; letter-spacing: -.02em; font-weight: 750; margin-bottom: 20px; }
p { font-size: 25px; line-height: 1.46; color: #c3cedb; }
.big { font-size: 30px; line-height: 1.4; color: #dce5ef; }
.term { background: #05080c; border: 1px solid #1d2733; border-radius: 10px; padding: 20px 24px;
        font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 17.5px; line-height: 1.62;
        color: #cfdae6; white-space: pre-wrap; margin-top: 16px; }
.term .dim { color: #6b7a8b; } .term .g { color: #4ade80; } .term .y { color: #fbbf24; }
.term .v { color: #a78bfa; }
.cap { position: absolute; left: 0; bottom: 0; width: 1280px; padding: 18px 66px 20px;
       background: #060a0e; border-top: 1px solid #1a2330; font-size: 22px; color: #9fb0c2;
       line-height: 1.35; }
table { border-collapse: collapse; width: 100%; margin-top: 10px; }
th, td { text-align: left; padding: 11px 14px; font-size: 22px; border-bottom: 1px solid #1d2733; }
th { font-size: 15px; text-transform: uppercase; letter-spacing: .08em; color: #7d8b9b; font-weight: 700; }
code { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: .93em;
       background: #141c26; padding: 2px 7px; border-radius: 5px; color: #d9e3ee; }
.yes { color: #4ade80; font-weight: 700; } .no { color: #f87171; font-weight: 700; }
.warn { color: #fbbf24; font-weight: 700; }
.rule { height: 5px; width: 88px; background: #8b7cf6; border-radius: 3px; margin-bottom: 26px; }
.row { display: flex; gap: 20px; margin-top: 14px; }
.card { flex: 1; border: 1px solid #1d2733; border-radius: 11px; padding: 22px 24px; background: #0e141b; }
.stat { font-size: 60px; font-weight: 800; letter-spacing: -.03em; line-height: 1; }
.sl { font-size: 18px; color: #8d9cad; margin-top: 10px; line-height: 1.4; }
.fill { flex: 1; }
"""


def scene(body, caption, seconds):
    return {
        "html": f"<!DOCTYPE html><html><head><meta charset='utf-8'><style>{CSS}</style></head>"
                f"<body><div class='wrap'>{body}</div><div class='cap'>{caption}</div></body></html>",
        "seconds": seconds,
    }


def mk(found, name, control=False):
    if name not in found:
        return "<span class='no'>not found</span>"
    # A hit in the control is not a win for us: it means the name was reinvented
    # without any shared context. Colour it as the warning it is, not as a success.
    if control:
        return "<span class='warn'>found &mdash; reinvented</span>"
    return "<span class='yes'>found</span>"


SCENES = [
    scene(
        "<div class='fill'></div>"
        "<div class='rule'></div>"
        "<h1>One Memory,<br>Every Coding Agent</h1>"
        "<p style='margin-top:26px;font-size:27px'>A decision made by one vendor's coding agent, "
        "followed by another's &mdash; in a separate session, without being told.</p>"
        "<p style='margin-top:22px;font-size:20px;color:#7d8b9b'>ContextCon &middot; Theme 01 &middot; "
        "Built on Meko, running locally</p>"
        "<div class='fill'></div>",
        "No narration. Every terminal pane below quotes output committed in the repository under "
        "<code>bench/runs/</code> &mdash; nothing is re-enacted.", 7),

    scene(
        "<div class='kick'>The problem</div>"
        "<h2>Two agents, two sets of assumptions</h2>"
        "<p class='big'>Claude Code works something out at 10:00. Codex contradicts it at 11:00.</p>"
        "<p style='margin-top:22px'>Not because either is wrong, but because there is nowhere for the "
        "first to put what it learned where the second will look. Standards live in git and are read "
        "by nobody at the moment they matter. Session knowledge dies with the session.</p>",
        "The theme asks for one memory every coding agent can reach. This entry builds it, and then "
        "tries to measure whether it changes the code.", 17),

    scene(
        "<div class='kick'>What this is</div>"
        "<h2>One datapack, two agents, both directions</h2>"
        "<div class='term'>   docs in git  ──upload──▶  ┌──────────────────────────┐\n"
        "                             │  Meko datapack           │\n"
        "<span class='v'>Claude Code</span> ◀── context_search ──▶ │  berthwise-context       │\n"
        "      │                      │                          │\n"
        "      └──── memory_add ────▶ │  18 standards and ADRs   │\n"
        "                             │  + memories agents write │\n"
        "   <span class='v'>Codex</span>     ◀── context_search ──▶ └──────────────────────────┘</div>"
        "<p style='margin-top:20px'>Reviewed documents stay in git; Meko indexes a copy. What an agent "
        "works out while coding has no document to live in &mdash; that goes to memory.</p>",
        "Meko runs as a local binary. No cloud account, no usage cap, nothing that expires before judging.", 17),

    scene(
        "<div class='kick'>Act 1 &middot; Claude Code</div>"
        "<h2>One agent implements, and records what it decided</h2>"
        "<div class='term'>" + html.escape(
            "I implemented the partial refund; all 82 tests and the typecheck pass.\n"
            "- A new `reverses_entry_id` column points at the payment's `led_` ledger entry.\n"
            "- Total refunds can't exceed the payment (`409 refund_exceeds_payment`).\n"
            "- I saved a confirmation of the decision to the shared memory with the\n"
            "  `MARKERS:` line, and logged the reasoning and plan.") + "</div>"
        "<p style='margin-top:18px'>It names the identifiers that make its design recognisable, so the "
        "next agent's work can be checked against them.</p>",
        "Real output, committed at bench/runs/cross-agent/agent-a-claude/stdout.txt", 23),

    scene(
        "<div class='kick'>The marker line</div>"
        "<h2>Five identifiers, chosen by the first agent</h2>"
        "<div class='term'>MARKERS: " + ", ".join(f"<span class='v'>{html.escape(m)}</span>" for m in MARKERS) +
        "</div>"
        "<p style='margin-top:22px' class='big'>Two of these are structural. Three are specific to refunds "
        "&mdash; and a bounced cheque is not a refund.</p>"
        "<p style='margin-top:18px'>So we should expect the structural ones to carry and the refund-specific "
        "ones not to. Predicting which should fail, before running it, is what makes the result readable.</p>",
        "The markers are written by the first agent into Meko, not chosen by us afterwards.", 19),

    scene(
        "<div class='kick'>Act 2 &middot; Codex, a separate session</div>"
        "<h2>A different agent, a different task, no mention of the decision</h2>"
        "<p class='big'>Codex is asked to reverse a bounced cheque. It is never told what Claude Code "
        "decided an hour earlier.</p>"
        "<div class='term'>" + html.escape(
            "Implemented `reverseBouncedCheque` using the team's shared Meko decision.\n"
            "- Appends a positive `bounced_cheque` ledger entry linked to the original payment.\n"
            "- Adds migrations 0007 and 0008, domain tests, and DECISION.md with exact\n"
            "  quotes from Meko.") + "</div>",
        "Real output, committed at bench/runs/cross-agent/agent-b-codex/stdout.txt", 21),

    scene(
        "<div class='kick'>The result</div>"
        "<h2>Which markers crossed, and which did not</h2>"
        "<table><tr><th>Marker</th><th style='width:24%'>With datapack</th><th style='width:26%'>Control, no datapack</th></tr>"
        + "".join(
            f"<tr><td><code>{html.escape(m)}</code></td><td>{mk(B_FOUND, m)}</td>"
            f"<td>{mk(CTRL_FOUND, m, control=True)}</td></tr>"
            for m in MARKERS) +
        "</table>"
        f"<p style='margin-top:20px' class='big'><b>{VERDICT['with']} of {VERDICT['markers']} with the "
        f"datapack, {VERDICT['without']} of {VERDICT['markers']} without.</b> Replicated across three "
        "independent runs.</p>",
        "The two misses are correct behaviour: refundPayment and RefundExceedsPayment are refund-specific, "
        "and this task is a bounced cheque.", 24),

    scene(
        "<div class='kick'>Why there is a control</div>"
        "<h2>One of our three wins is not a win</h2>"
        "<p class='big'><code>reverses_entry_id</code> appears in the control too. Codex invented the same "
        "column name with no datapack at all.</p>"
        "<p style='margin-top:22px'>It is a natural name, and an obvious convention gets reinvented. "
        "Reinvention is not transfer. <b>Without the control we would have counted it as evidence.</b></p>"
        "<p style='margin-top:18px'>Which leaves <code>sumReversalsMinor</code> as the real finding: an "
        "arbitrary camelCase helper, invented an hour earlier, appearing in six files of a different "
        "agent's work.</p>",
        "Every number in this entry is a difference between two conditions, never an absolute count.", 22),

    scene(
        "<div class='kick'>Retrieval, measured</div>"
        "<h2>What targeted context costs against pasting it all</h2>"
        "<div class='row' style='margin-top:22px'>"
        "<div class='card' style='text-align:center'><div class='stat'>57,800</div>"
        "<div class='sl'>tokens actually sent, across 111 searches</div></div>"
        "<div class='card' style='text-align:center'><div class='stat' style='color:#7d8b9b'>2,094,000</div>"
        "<div class='sl'>tokens if the whole knowledge base were pasted</div></div>"
        "<div class='card' style='text-align:center'><div class='stat' style='color:#4ade80'>36&times;</div>"
        "<div class='sl'>less context sent for the same work</div></div></div>",
        "Counted from Meko's own server-side request log over the full benchmark run, not estimated.", 17),

    scene(
        "<div class='kick'>The measurement we are least happy with</div>"
        "<h2>Ten tasks, both conditions, and a result that is nearly nothing</h2>"
        "<div class='row' style='margin-top:18px'>"
        "<div class='card' style='text-align:center'><div class='stat' style='font-size:50px'>2 &rarr; 1</div>"
        "<div class='sl'>standards violations, without &rarr; with</div></div>"
        "<div class='card' style='text-align:center'><div class='stat' style='font-size:50px'>1 / 9 / 0</div>"
        "<div class='sl'>tasks better &middot; unchanged &middot; worse</div></div>"
        "<div class='card' style='text-align:center'><div class='stat' style='font-size:50px'>10 of 10</div>"
        "<div class='sl'>tasks compared, raw logs committed</div></div></div>"
        "<p style='margin-top:24px'><b>A difference of one incident is too few to express as a percentage, "
        "and we do not.</b> The reference service is compliant by construction, so there is little left "
        "to violate.</p>",
        "We declined to add an eleventh task after seeing this. Choosing a task once you know the answer "
        "is advertising, not measurement.", 22),

    scene(
        "<div class='fill'></div>"
        "<div class='rule'></div>"
        "<h2 style='font-size:46px'>Check it yourself</h2>"
        "<p class='big'>Every benchmark cell ships its stdout, the agent's changed files and the per-run "
        "JSON. <code>scripts/check.sh</code> runs the tests, the standards checker, a privacy scan and "
        "gitleaks in one command.</p>"
        "<p style='margin-top:26px;font-size:26px;color:#a78bfa'>github.com/AlexRosen23/contextcon-one-memory</p>"
        "<div class='fill'></div>",
        "The sample project, its team and its decision records are fictional, written for this entry so a "
        "realistic body of team context could be published openly.", 14),
]


def main():
    FRAMES.mkdir(exist_ok=True)
    concat = []
    for i, sc in enumerate(SCENES):
        src = FRAMES / f"scene{i:02d}.html"
        png = FRAMES / f"scene{i:02d}.png"
        src.write_text(sc["html"], encoding="utf-8")
        subprocess.run(
            [CHROME, "--headless", "--disable-gpu", "--hide-scrollbars",
             "--window-size=1280,720", f"--screenshot={png}", f"file://{src}"],
            check=True, capture_output=True)
        if not png.exists():
            sys.exit(f"frame {i} did not render")
        concat.append(f"file '{png}'\nduration {sc['seconds']}")
    # ffmpeg's concat demuxer needs the last image repeated to honour its duration
    concat.append(f"file '{FRAMES / f'scene{len(SCENES)-1:02d}.png'}'")
    lst = FRAMES / "concat.txt"
    lst.write_text("\n".join(concat) + "\n", encoding="utf-8")

    out = HERE / "ContextCon_OneMemory_demo.mp4"
    subprocess.run(
        ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(lst),
         "-vf", "fps=25,format=yuv420p", "-c:v", "libx264", "-preset", "medium",
         "-crf", "20", "-movflags", "+faststart", str(out)],
        check=True, capture_output=True)
    total = sum(s["seconds"] for s in SCENES)
    print(f"scenes: {len(SCENES)}  intended: {total}s ({total//60}:{total%60:02d})")
    print(f"wrote {out} ({out.stat().st_size/1_000_000:.1f} MB)")


if __name__ == "__main__":
    main()
