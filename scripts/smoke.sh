#!/usr/bin/env bash
# Uji asap Metups: seluruh jalur dari proxy HTTPS sampai rekap dan Comi. Keluar non-nol di langkah pertama yang gagal.
#
#   PROVIDERS_MODE=demo docker compose up -d --build && bash scripts/smoke.sh
#
# Syarat: tumpukan sudah jalan dengan PROVIDERS_MODE=demo (isi sintetis; penyedia nyata butuh GPU dan model), dari akar repo.
# Membuat satu akun admin sekali pakai (sandi acak, tak dicetak) dan menonaktifkannya di akhir bila masih ada admin lain.
# Jalankan hanya di tumpukan pengembangan atau baru: ia meninggalkan satu rapat "Uji asap".
#   SMOKE_WAIT (bawaan 60)  berapa kali (tiap 2 detik) menunggu API sehat sebelum menyerah.
#   BASE_URL (bawaan https://localhost)  alamat yang diuji; sertifikat CA internal Caddy tidak diverifikasi (-k) karena ini uji lokal.
set -euo pipefail

BASE_URL="${BASE_URL:-https://localhost}"
WAV="backend/tests/fixtures/tiny.wav"
STEP="mulai"
TMP="$(mktemp -d)"
JAR="$TMP/cookies.txt"
trap 'rc=$?; rm -rf "$TMP"; [ $rc -eq 0 ] || echo "SMOKE GAGAL pada langkah: $STEP" >&2' EXIT

step() { STEP="$1"; echo "- $1"; }

# call METHOD PATH STATUS_YANG_DIHARAPKAN [argumen curl...]  ->  $BODY berisi isi jawaban
call() {
  local method=$1 path=$2 expect=$3
  shift 3
  local out
  out=$(curl -sS -k --max-time 60 -X "$method" -b "$JAR" -c "$JAR" -w $'\n%{http_code}' "$@" "$BASE_URL$path")
  STATUS=${out##*$'\n'}
  BODY=${out%$'\n'*}
  if [ "$STATUS" != "$expect" ]; then
    echo "status $STATUS, seharusnya $expect: ${BODY:0:300}" >&2
    return 1
  fi
}
json_id() { printf '%s' "$BODY" | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2; }

[ -f "$WAV" ] || { echo "Jalankan dari akar repo ($WAV tidak ditemukan)." >&2; exit 2; }

step "API sehat lewat proxy"
for _ in $(seq 1 "${SMOKE_WAIT:-60}"); do
  [ "$(curl -s -k -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/api/health" || true)" = "200" ] && break
  sleep 2
done
call GET /api/health 200

step "penyedia berjalan dalam mode demo"
mode=$(docker compose exec -T api printenv PROVIDERS_MODE | tr -d '\r')
[ "$mode" = "demo" ] || { echo "PROVIDERS_MODE=$mode; uji asap butuh demo (jalankan: PROVIDERS_MODE=demo docker compose up -d --build)." >&2; exit 1; }

step "http dialihkan ke https"
if [ "${BASE_URL#https://localhost}" != "$BASE_URL" ]; then
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://localhost:${HTTP_PORT:-80}/" || true)
  [ "$code" = "308" ] || { echo "http mengembalikan $code, seharusnya 308" >&2; exit 1; }
fi

step "buat akun admin sekali pakai"
EMAIL="smoke-$(date +%s)@example.test"
PASSWORD="$(head -c 24 /dev/urandom | base64 | tr -d '/+=\n' | cut -c1-20)Aa1"
docker compose exec -T -e ADMIN_PASSWORD="$PASSWORD" api python -m metups.cli create-admin --email "$EMAIL" --name "Uji Asap" >/dev/null

step "masuk"
call POST /api/auth/login 200 -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}"
CSRF=$(printf '%s' "$BODY" | grep -o '"csrf_token":"[^"]*"' | cut -d'"' -f4)
[ -n "$CSRF" ] || { echo "token CSRF tidak ada di jawaban login" >&2; exit 1; }
ME=$(json_id)
AUTH=(-H "X-CSRF-Token: $CSRF")

step "buat rapat"
call POST /api/meetings 201 "${AUTH[@]}" -H 'Content-Type: application/json' -d "{\"title\":\"Uji asap\",\"started_at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"participant_ids\":[]}"
MEETING=$(json_id)

step "unggah audio"
call POST "/api/meetings/$MEETING/audio" 202 "${AUTH[@]}" -F "file=@$WAV"

step "tunggu pemrosesan selesai"
state=""
for _ in $(seq 1 90); do
  call GET "/api/meetings/$MEETING/status" 200
  state=$(printf '%s' "$BODY" | grep -o '"state":"[a-z]*"' | cut -d'"' -f4)
  case "$state" in done | failed) break ;; esac
  sleep 2
done
[ "$state" = "done" ] || { echo "status akhir: ${state:-tak diketahui} ($BODY)" >&2; exit 1; }

step "rekap dan transkrip tersedia"
call GET "/api/meetings/$MEETING" 200
printf '%s' "$BODY" | grep -q '"summary":{' || { echo "rapat selesai tetapi tanpa rekap" >&2; exit 1; }
printf '%s' "$BODY" | grep -q '"segments":\[{' || { echo "rapat selesai tetapi tanpa transkrip" >&2; exit 1; }

step "audio bisa diputar (Range)"
code=$(curl -sS -k --max-time 30 -o /dev/null -w '%{http_code}' -b "$JAR" -H 'Range: bytes=0-9' "$BASE_URL/api/meetings/$MEETING/audio")  # badan biner tak perlu ditangkap
[ "$code" = "206" ] || { echo "audio mengembalikan $code, seharusnya 206" >&2; exit 1; }

step "Comi menjawab lewat SSE"
call POST /api/chat/sessions 201 "${AUTH[@]}" -H 'Content-Type: application/json' -d '{}'
SESSION=$(json_id)
call POST "/api/chat/sessions/$SESSION/messages" 200 "${AUTH[@]}" -H 'Content-Type: application/json' -d '{"content":"Apa isi rapat hari ini?"}'
printf '%s' "$BODY" | grep -q 'event: thinking' || { echo "aliran Comi tanpa peristiwa thinking" >&2; exit 1; }
printf '%s' "$BODY" | grep -q 'event: done' || { echo "aliran Comi tidak selesai dengan done: ${BODY:0:300}" >&2; exit 1; }

step "kesehatan sistem (admin)"
call GET /api/admin/health 200
printf '%s' "$BODY" | grep -q '"db":"ok"' || { echo "basis data tidak sehat: $BODY" >&2; exit 1; }

step "bersihkan akun uji"
if call PATCH "/api/admin/users/$ME" 200 "${AUTH[@]}" -H 'Content-Type: application/json' -d '{"active":false}' 2>/dev/null; then
  :
else
  echo "  (akun uji tetap aktif karena satu-satunya admin; sandinya acak dan tak diketahui siapa pun)"
fi

echo "SMOKE OK"
