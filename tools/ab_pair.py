#!/usr/bin/env python3
"""Unlabeled A/B pair builder: python3 tools/ab_pair.py OURS.png REF.jpg OUT_DIR NAME
Scales both to 960x540, places them in random left/right order with neutral labels "A"/"B"
(no game names), and appends the key to OUT_DIR/.key_NAME.txt (reviewer should not open it
until after judging). Requires ffmpeg."""
import random, subprocess, sys, os
ours, ref, out, name = sys.argv[1:5]
os.makedirs(out, exist_ok=True)
flip = random.SystemRandom().random() < 0.5
left, right = (ref, ours) if flip else (ours, ref)
dst = os.path.join(out, f"pair_{name}.png")
vf = ("[0:v]scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:(ow-iw)/2:(oh-ih)/2[a];"
      "[1:v]scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:(ow-iw)/2:(oh-ih)/2[b];"
      "[a][b]hstack=inputs=2,pad=1940:580:10:40:color=0x202020")
subprocess.run(["ffmpeg","-loglevel","error","-y","-i",left,"-i",right,"-filter_complex",vf,dst],check=True)
with open(os.path.join(out, f".key_{name}.txt"), "w") as f: f.write(f"A(left)={'reference' if flip else 'ours'} B(right)={'ours' if flip else 'reference'}\n")
print(dst)
