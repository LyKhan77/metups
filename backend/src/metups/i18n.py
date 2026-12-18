"""Pesan galat menurut bahasa permintaan. Sumber pesan adalah teks Indonesia (msgid) yang dilempar bersama galatnya;
`EN` memuat terjemahan English. Pesan bertanda `{param}` mendapat nilainya dari argumen kata kunci galat. Bahasa
dipilih dari `Accept-Language` (klien web mengirim bahasa antarmuka yang sedang dipakai); selain English: Indonesia."""
import re

DEFAULT_LOCALE = "id"
LOCALES = ("id", "en")

_RANGE = re.compile(r"^\s*([A-Za-z]{1,8}|\*)(?:-[A-Za-z0-9-]*)?\s*(?:;\s*q\s*=\s*([0-9.]+))?\s*$")


def parse_accept_language(header: str | None) -> str:
    """"en-US,en;q=0.9,id;q=0.8" -> "en". Hanya id dan en yang dikenal; urutan ditentukan bobot q, bahasa lain diabaikan."""
    best, best_q = DEFAULT_LOCALE, 0.0
    for part in (header or "").split(","):
        m = _RANGE.match(part)
        if not m:
            continue
        tag = m.group(1).lower()
        try:
            q = float(m.group(2)) if m.group(2) is not None else 1.0
        except ValueError:
            continue
        if tag in LOCALES and q > best_q:
            best, best_q = tag, q
    return best


DAY_NAMES = {
    "id": ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"],
    "en": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
}
_DEFAULT_SPEAKER = re.compile(r"^Pembicara (\d+|\?)$")


def language_of(value: str | None) -> str:
    """Bahasa yang didukung untuk isi (rekap, ekspor, Comi); nilai kosong atau tak dikenal jatuh ke Indonesia."""
    return value if value in LOCALES else DEFAULT_LOCALE


def day_name(weekday: int, locale: str) -> str:
    return DAY_NAMES[language_of(locale)][weekday]


def localize_speaker(label: str, locale: str) -> str:
    """Label bawaan "Pembicara N" tersimpan sebagai teks Indonesia; ditampilkan sebagai "Speaker N" dalam English. Nama lain tak diubah."""
    m = _DEFAULT_SPEAKER.match(label)
    return f"Speaker {m.group(1)}" if m and locale == "en" else label


# Teks untuk pengguna yang bukan galat (tidak dilempar), tetap diterjemahkan lewat katalog yang sama.
NON_ERROR_MESSAGES = {"Terhubung. Model menjawab: {answer}"}


def translate_message(message: str, params: dict, locale: str) -> str:
    """Teks galat dalam `locale`; pesan yang tak ada di katalog tampil apa adanya (teks sumber)."""
    text = EN.get(message, message) if locale == "en" else message
    return text.format(**params) if params else text


EN: dict[str, str] = {
    # akses dan sesi
    "Silakan masuk terlebih dahulu.": "Please sign in first.",
    "Token CSRF tidak valid.": "The CSRF token is not valid.",
    "Hanya admin yang boleh melakukan ini.": "Only admins may do this.",
    "Email atau kata sandi salah.": "Incorrect email or password.",
    "Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi.": "Too many sign-in attempts. Try again in a few minutes.",
    # rapat
    "Rapat tidak ditemukan.": "Meeting not found.",
    "Pembicara tidak ditemukan.": "Speaker not found.",
    "Percakapan tidak ditemukan.": "Conversation not found.",
    "Tugas tidak ditemukan.": "Task not found.",
    "Anggota tidak ditemukan.": "Member not found.",
    "Judul rapat wajib diisi dan maksimal {max} karakter.": "The meeting title is required and can be at most {max} characters.",
    "Ada peserta yang tidak ditemukan atau sudah nonaktif.": "Some participants were not found or are inactive.",
    "Hanya pembuat rapat atau admin yang boleh mengubah, memproses ulang, atau menghapus rapat ini.": "Only the meeting's creator or an admin may edit, reprocess or delete this meeting.",
    "Tidak ada yang diubah: kirim judul atau daftar peserta.": "Nothing was changed: send a title or a participant list.",
    "Rapat ini sedang diproses atau menunggu giliran; tunggu sampai selesai sebelum menghapusnya.": "This meeting is being processed or is waiting its turn; wait until it finishes before deleting it.",
    "Ketik judul rapat persis seperti aslinya untuk mengonfirmasi penghapusan.": "Type the meeting title exactly as it is to confirm the deletion.",
    "Rentang tanggal terbalik: tanggal awal setelah tanggal akhir.": "The date range is reversed: the start date is after the end date.",
    "Pilih salah satu peserta rapat ini.": "Choose one of this meeting's participants.",
    "Jumlah yang diketik tidak sama dengan jumlah rapat yang dipilih; tidak ada yang dihapus.": "The number typed does not match the number of selected meetings; nothing was deleted.",
    "Tak satu pun rapat yang dipilih punya rekap untuk diekspor.": "None of the selected meetings has a summary to export.",
    "Rapat ini belum selesai diproses; rekap baru bisa dibuat setelah transkrip siap.": "This meeting has not finished processing; a summary can only be made once the transcript is ready.",
    "Rapat ini belum punya transkrip, jadi rekap tak bisa dibuat. Gunakan Proses ulang transkrip dari menu Aksi rapat.": "This meeting has no transcript, so a summary cannot be made. Use Reprocess transcript from the Meeting actions menu.",
    "Rekap belum tersedia untuk rapat ini.": "No summary is available for this meeting yet.",
    "Sumber tidak valid: segmen {segment} tidak ada di rapat ini.": "Invalid source: segment {segment} is not in this meeting.",
    "Rapat ini belum selesai diproses; proses ulang bisa dilakukan setelah selesai atau gagal.": "This meeting has not finished processing; it can be reprocessed once it is done or has failed.",
    "Audio rapat ini sudah dihapus sesuai kebijakan retensi, jadi tidak bisa diproses ulang. Transkrip dan rekap lama tetap tersedia.": "This meeting's audio was deleted under the retention policy, so it cannot be reprocessed. The old transcript and summary remain available.",
    "Berkas audio tidak ditemukan di server, jadi rapat ini tidak bisa diproses ulang.": "The audio file was not found on the server, so this meeting cannot be reprocessed.",
    "Rapat ini sedang diproses atau menunggu giliran.": "This meeting is being processed or is waiting its turn.",
    # audio
    "Berkas melebihi batas {max_mb} MB.": "The file exceeds the {max_mb} MB limit.",
    "Total rekaman melebihi batas {max_mb} MB.": "The total recording exceeds the {max_mb} MB limit.",
    "Potongan terlalu besar.": "The chunk is too large.",
    "Potongan kosong tidak diterima.": "Empty chunks are not accepted.",
    "Belum ada potongan rekaman yang diterima.": "No recording chunks have been received yet.",
    "Potongan hilang: {missing}. Kirim ulang potongan itu lalu selesaikan lagi.": "Missing chunks: {missing}. Send those chunks again, then finish again.",
    "Rapat ini sudah memiliki audio yang diproses atau sedang menunggu giliran.": "This meeting already has audio that is processed or waiting its turn.",
    "Audio rapat ini sudah dihapus sesuai kebijakan retensi. Transkrip dan rekap tetap tersedia.": "This meeting's audio was deleted under the retention policy. The transcript and summary remain available.",
    "Audio untuk rapat ini belum tersedia.": "There is no audio for this meeting yet.",
    "Berkas audio tidak ditemukan di server.": "The audio file was not found on the server.",
    "Berkas audio tidak bisa dibaca (waktu habis).": "The audio file could not be read (timed out).",
    "Berkas kosong. Pilih file audio yang berisi rekaman.": "The file is empty. Choose an audio file that contains a recording.",
    "Berkas ini bukan audio yang bisa dibaca. Gunakan mp3, wav, m4a, mp4, webm, ogg, atau flac.": "This file is not readable audio. Use mp3, wav, m4a, mp4, webm, ogg or flac.",
    "Berkas ini tidak berisi trek audio.": "This file contains no audio track.",
    "Audio kosong: tidak ada suara yang bisa diproses.": "The audio is empty: there is no sound to process.",
    "Rekaman terlalu panjang ({hours:.1f} jam). Batasnya {max_hours:g} jam per rapat.": "The recording is too long ({hours:.1f} hours). The limit is {max_hours:g} hours per meeting.",
    # akun, suara, pengaturan
    "Email sudah terdaftar.": "That email is already registered.",
    "Harus tersisa minimal satu admin aktif.": "At least one active admin must remain.",
    "Persetujuan diperlukan sebelum suara didaftarkan.": "Consent is required before a voice is enrolled.",
    "Kirim {min} sampai {max} contoh suara.": "Send {min} to {max} voice samples.",
    "Belum ada contoh suara.": "There are no voice samples yet.",
    "Contoh suara tidak konsisten. Rekam ulang ketiganya.": "The voice samples are inconsistent. Record all three again.",
    "Contoh suara tidak bisa dipakai (tanpa suara). Rekam ulang di tempat yang lebih tenang.": "The voice samples cannot be used (no speech). Record again in a quieter place.",
    "Contoh suara terlalu besar. Rekam satu kalimat saja.": "The voice sample is too large. Record just one sentence.",
    "Tidak ada pengaturan yang dikirim.": "No settings were sent.",
    "Kunci API yang tersimpan tidak bisa dibuka karena SECRET_KEY berubah. Masukkan kunci API lagi di Pengaturan.": "The saved API key cannot be opened because SECRET_KEY changed. Enter the API key again in Settings.",
    "Alamat LLM harus berupa URL http:// atau https://.": "The LLM address must be an http:// or https:// URL.",
    "Nama model wajib diisi.": "The model name is required.",
    "Alamat ini di luar jaringan lokal: transkrip rapat akan dikirim ke server tersebut. Konfirmasi untuk melanjutkan.": "This address is outside the local network: meeting transcripts will be sent to that server. Confirm to continue.",
    "LLM belum dikonfigurasi. Atur alamat, model, dan kunci di Pengaturan.": "The LLM is not configured. Set the address, model and key in Settings.",
    "Batas retensi audio harus 0 sampai {max} hari, atau kosong untuk menyimpan selamanya.": "The audio retention limit must be 0 to {max} days, or empty to keep audio forever.",
    # LLM
    "Server LLM ({host}) menjawab {status}. Coba lagi sebentar lagi.": "The LLM server ({host}) answered {status}. Try again in a moment.",
    "Permintaan ke LLM ditolak ({status}): {body}": "The request to the LLM was rejected ({status}): {body}",
    "Server LLM ({host}) tidak menjawab dalam {seconds:g} detik.": "The LLM server ({host}) did not answer within {seconds:g} seconds.",
    "Server LLM tidak terjangkau ({host}). Periksa alamat dan apakah servernya menyala.": "The LLM server could not be reached ({host}). Check the address and whether the server is running.",
    "Jawaban LLM tidak sesuai format yang diharapkan.": "The LLM's answer does not match the expected format.",
    "LLM mengirim pemanggilan alat dengan argumen yang rusak.": "The LLM sent a tool call with malformed arguments.",
    "Aliran jawaban LLM tidak sesuai format.": "The LLM's answer stream does not match the expected format.",
    "Model transkripsi tidak dikenal.": "Unknown transcription model.",
    "Unduhan model lain sedang berjalan; tunggu sampai selesai.": "Another model download is in progress; wait until it finishes.",
    "Daftar model dari server kosong atau tidak sesuai format.": "The server's model list is empty or not in the expected format.",
    # Comi (peristiwa SSE `error`)
    "Model bahasa belum diatur. Minta admin mengaturnya di Pengaturan.": "The language model is not set up. Ask an admin to set it in Settings.",
    "Comi sedang tidak bisa dihubungi. Coba lagi sebentar lagi, atau beri tahu admin kalau terus begini.": "Comi can't be reached right now. Try again in a moment, or tell an admin if this keeps happening.",
    "Comi tidak bisa menjawab sekarang. Coba lagi, atau beri tahu admin kalau terus begini.": "Comi can't answer right now. Try again, or tell an admin if this keeps happening.",
    "Aku tidak bisa menyertakan sumber yang sah untuk jawaban ini, jadi aku tidak menampilkannya. Coba tanyakan dengan cara lain.": "I can't attach a valid source to this answer, so I'm not showing it. Try asking another way.",
    "Aku tidak berhasil menyusun jawaban. Coba ulangi pertanyaanmu dengan lebih spesifik.": "I couldn't put together an answer. Try your question again with more detail.",
    "Terhubung. Model menjawab: {answer}": "Connected. The model answered: {answer}",
}
