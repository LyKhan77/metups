#!/usr/bin/env bash
# Menahan puncak audio di bawah 0 dBFS pada hasil render (puncak benar render mentah: +0,5 dBFS) tanpa mengodekan ulang video.
set -euo pipefail
cd "$(dirname "$0")/../out"
for f in metups-16x9.mp4 metups-9x16.mp4; do
  ffmpeg -v error -y -i "$f" -c:v copy -af "alimiter=limit=0.84:attack=3:release=60:level=false" -c:a aac -b:a 192k -movflags +faststart "tmp-$f" && mv "tmp-$f" "$f"
done
