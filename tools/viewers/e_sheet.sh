#!/bin/sh
# usage: tools/viewers/e_sheet.sh <mode> <t0> <steps> <out-prefix> [extra-query]
# Captures e_fx.html frames in manual mode and tiles them (3 per row) into <out-prefix>_sheet.png
set -e
MODE=$1; T0=$2; STEPS=$3; OUT=$4; EXTRA=$5
node tools/capture.mjs --url "http://localhost:5173/tools/viewers/e_fx.html?fx=$MODE&manual=1&t=$T0$EXTRA" --script tools/viewers/e_seq.mjs --steps "$STEPS" --prefix "$OUT" --w 960 --h 540 --wait 300 | grep -E '"errors"|error|pageerror' || true
N=$(echo "$STEPS" | tr ',' '\n' | wc -l)
ARGS=""; F=""; i=0
while [ $i -lt $N ]; do ARGS="$ARGS -i ${OUT}_$i.png"; F="$F[$i]scale=480:270[s$i];"; i=$((i+1)); done
# pad to multiple of 3
COLS=3; ROWS=$(( (N + COLS - 1) / COLS )); L=""; i=0
while [ $i -lt $((ROWS*COLS)) ]; do if [ $i -lt $N ]; then L="$L[s$i]"; else F="$F color=black:s=480x270:d=1[s$i];"; L="$L[s$i]"; fi; i=$((i+1)); done
ffmpeg -loglevel error -y $ARGS -filter_complex "${F}${L}xstack=inputs=$((ROWS*COLS)):layout=$(python3 -c "print('|'.join(f'{(i%3)*480}_{(i//3)*270}' for i in range($ROWS*3)))")" -frames:v 1 "${OUT}_sheet.png"
