#!/usr/bin/env bash
# Membuat GIF untuk README dari render dan rekaman. Dijalankan dari folder promo/. Perlu ffmpeg.
#   bash scripts/make-gifs.sh
set -euo pipefail
OUT=../docs/media
mkdir -p "$OUT"
palette() { # masukan keluaran lebar fps warna [opsi -ss/-t lewat PRE]
  local in="$1" out="$2" w="$3" fps="$4" colors="$5"
  ffmpeg -v error -y $PRE -i "$in" -vf "fps=$fps,scale=$w:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=$colors:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" -loop 0 "$out"
  printf "%s %s KB\n" "$out" "$(( $(wc -c < "$out") / 1024 ))"
}
# hero: bab "Cited recap" dan awal "Ask Comi" dari master (27 dtk sampai 39 dtk)
PRE="-ss 27 -t 12" palette out/metups-16x9.mp4 "$OUT/promo.gif" 860 15 128
# tutorial pemakaian: rekaman aplikasi nyata
PRE="" palette .cache/tutorial/tutorial-app.webm "$OUT/tutorial-app.gif" 860 10 96
# tutorial pemasangan: terminal TUI (render komposisi TutorialSetup lebih dulu)
[ -f out/tutorial-setup.mp4 ] && PRE="" palette out/tutorial-setup.mp4 "$OUT/tutorial-setup.gif" 800 12 64
# bab "Not a mockup": rekaman nyata aplikasi memproses rekaman test case (master, 5,4 dtk sampai 20,4 dtk)
PRE="-ss 5.4 -t 15" palette out/metups-16x9.mp4 "$OUT/live-demo.gif" 860 12 128
