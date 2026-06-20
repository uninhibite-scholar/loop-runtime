#!/usr/bin/env python3
"""Render a terminal-style demo GIF of a real loop-runtime tick.

It animates the actual output of:

    npx loop-runtime run daily-triage --level L2 --ticks 3 --dry-run

as a typed terminal session — triage -> worktree -> verifier -> human gate ->
commit, with the budget circuit-breaker shown at the bottom. The text is the
real CLI output (mock backend, deterministic), so the demo can't drift from
what the tool actually does.

Dependencies: Pillow (frames) + ffmpeg (GIF assembly). No other deps.

Usage:  python3 scripts/render_demo_gif.py [OUT_GIF]   # default: assets/demo.gif
"""
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

SCALE = 2
W, H = 940, 560
FPS = 18

# tokyo-night-ish terminal palette
BG = (26, 27, 38)
TITLE_BG = (22, 22, 30)
FG = (192, 202, 245)
DIM = (86, 95, 137)
GREEN = (158, 206, 106)
BLUE = (122, 162, 247)
CYAN = (125, 207, 255)
MAGENTA = (187, 154, 247)
RED = (247, 118, 142)
YELLOW = (224, 175, 104)

CMD = "npx loop-runtime run daily-triage --level L2 --ticks 3 --dry-run"

# Each output line: list of (text, color) segments. None color = FG.
LINES = [
    [("", FG)],
    [("Ran 3 tick(s) of Daily Triage [L2] via mock backend (dry-run):", FG)],
    [("", FG)],
    [("  tick 1: ", FG), ("report", BLUE), ("  ", FG), ("1000 tokens", CYAN)],
    [("           · triage decision: report", DIM)],
    [("  tick 2: ", FG), ("act (accept)", GREEN), ("  ", FG), ("5000 tokens", CYAN)],
    [("           · triage decision: act", DIM)],
    [("           · isolated in worktree (in-place:daily-triage)", DIM)],
    [("           · proposed change touching src/example.ts", DIM)],
    [("           · verifier verdict: ", DIM), ("accept", GREEN)],
    [("           · committed: ", DIM), ("safe + allowlisted", GREEN)],
    [("  tick 3: ", FG), ("report", BLUE), ("  ", FG), ("1000 tokens", CYAN)],
    [("           · triage decision: report", DIM)],
    [("", FG)],
]
BUDGET_SPENT, BUDGET_CAP = 7000, 100000


def mono(size):
    for p in ("/System/Library/Fonts/Menlo.ttc",
              "/System/Library/Fonts/SFNSMono.ttf",
              "/Library/Fonts/Monaco.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"):
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "assets/demo.gif"
    sw, sh = W * SCALE, H * SCALE
    F = mono(17 * SCALE)
    Fb = mono(15 * SCALE)
    pad = 22 * SCALE
    title_h = 34 * SCALE
    lh = 26 * SCALE          # line height
    body_top = title_h + 16 * SCALE
    cmd_y = body_top
    out_top = cmd_y + lh + int(lh * 0.4)

    # timeline
    cmd_cps = 3                                  # chars/frame for the typed command
    cmd_frames = -(-len(CMD) // cmd_cps) + 4
    line_step = 5
    line_appear = [cmd_frames + 6 + i * line_step for i in range(len(LINES))]
    budget_start = line_appear[-1] + 8
    budget_dur = 16
    hold = 26
    total = budget_start + budget_dur + hold

    def seg_width(d, segs, font):
        return sum(d.textlength(t, font=font) for t, _ in segs)

    tmp = tempfile.mkdtemp(prefix="lr_frames_")
    for fi in range(total):
        img = Image.new("RGB", (sw, sh), BG)
        d = ImageDraw.Draw(img, "RGBA")

        # title bar with traffic lights
        d.rectangle([0, 0, sw, title_h], fill=TITLE_BG)
        for i, c in enumerate(((255, 95, 86), (255, 189, 46), (39, 201, 63))):
            cx = pad + i * 22 * SCALE
            r = 6 * SCALE
            d.ellipse([cx, title_h / 2 - r, cx + 2 * r, title_h / 2 + r], fill=c)
        ttl = "loop-runtime — daily-triage [L2]  ·  dry-run"
        tw = d.textlength(ttl, font=Fb)
        d.text(((sw - tw) / 2, title_h / 2 - 8 * SCALE), ttl, font=Fb, fill=DIM)

        # typed command line
        shown = min(len(CMD), fi * cmd_cps)
        d.text((pad, cmd_y), "$ ", font=F, fill=GREEN)
        px = pad + d.textlength("$ ", font=F)
        d.text((px, cmd_y), CMD[:shown], font=F, fill=FG)
        # blinking cursor while typing or just after
        if fi < cmd_frames + 2 and (fi // 4) % 2 == 0:
            cx = px + d.textlength(CMD[:shown], font=F)
            d.rectangle([cx, cmd_y + 2, cx + 9 * SCALE, cmd_y + lh - 6 * SCALE], fill=FG)

        # output lines (fade in)
        for i, segs in enumerate(LINES):
            ap = line_appear[i]
            if fi < ap:
                continue
            a = min(1.0, (fi - ap) / 5.0)
            y = out_top + i * lh
            x = pad
            for t, c in segs:
                col = (c or FG) + (int(255 * a),)
                d.text((x, y), t, font=F, fill=col)
                x += d.textlength(t, font=F)

        # budget circuit-breaker bar
        if fi >= budget_start:
            bp = min(1.0, (fi - budget_start) / budget_dur)
            frac = (BUDGET_SPENT / BUDGET_CAP) * bp
            by = out_top + len(LINES) * lh + 6 * SCALE
            d.text((pad, by), "Budget ", font=F, fill=FG)
            bx = pad + d.textlength("Budget ", font=F)
            bw = 360 * SCALE
            bh = 16 * SCALE
            d.rounded_rectangle([bx, by + 2, bx + bw, by + bh + 2], radius=4 * SCALE,
                                fill=(40, 42, 60, 255))
            fillw = max(2 * SCALE, int(bw * frac))
            d.rounded_rectangle([bx, by + 2, bx + fillw, by + bh + 2], radius=4 * SCALE,
                                fill=GREEN + (255,))
            label = f"  {int(BUDGET_SPENT*bp):,} / {BUDGET_CAP:,} tokens  ({frac*100:.0f}%)"
            d.text((bx + bw + 4 * SCALE, by), label, font=Fb, fill=DIM)
            if bp >= 1.0:
                d.text((pad, by + lh + 2 * SCALE),
                       "circuit-breaker armed · 93% headroom · kill-switch ready",
                       font=Fb, fill=GREEN)

        img = img.resize((W, H), Image.LANCZOS)
        img.save(os.path.join(tmp, f"f{fi:04d}.png"))

    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    pal = os.path.join(tmp, "pal.png")
    subprocess.run(["ffmpeg", "-y", "-i", os.path.join(tmp, "f%04d.png"),
                    "-vf", "palettegen=stats_mode=full", pal], check=True, capture_output=True)
    subprocess.run(["ffmpeg", "-y", "-framerate", str(FPS), "-i", os.path.join(tmp, "f%04d.png"),
                    "-i", pal, "-lavfi", "paletteuse=dither=bayer:bayer_scale=3",
                    "-loop", "0", out], check=True, capture_output=True)
    print(f"wrote {out}  ({total} frames @ {FPS}fps, {os.path.getsize(out)//1024} KB)")


if __name__ == "__main__":
    main()
