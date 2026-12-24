# Ngulik Lagu

Web app (PWA) untuk belajar lagu di iPad/iPhone: chord, tampilan piano / gitar / bass, lirik, slowdown, loop, dan transpose.

## Cara pakai
- **Link YouTube / YouTube Music**: video diputar lewat pemutar resmi (slowdown 0.25×–1×, loop A–B). Audionya tidak bisa dianalisis, jadi chord diisi dengan menandai saat lagu berjalan atau menempel `m:ss Chord`.
- **Upload audio** (MP3/M4A/WAV milik sendiri): chord mayor/minor dideteksi otomatis di perangkat (tanpa server), lalu bisa dikoreksi.
- **Chord chart (tanpa rekam)**: untuk lagu dari link, tempel chart "chord di atas lirik" di Edit → Chart. App menyinkronkannya otomatis ke waktu lirik LRCLIB.
- **Nada real time**: untuk lagu yang dianalisis dari audio (file atau mikrofon), tuts piano dan fret bass menyala sesuai nada yang terdeteksi saat lagu berjalan.
- **Lirik**: dicari otomatis dari [LRCLIB](https://lrclib.net), atau ditempel manual (format LRC untuk lirik berjalan).
- Tombol **Piano / Gitar / Bass / Lirik** menyalakan atau mematikan tiap tampilan. **Mode pemula** menyederhanakan chord (mis. Am7 → Am).

- **Analisis Pro** (file audio & rekaman mikrofon): model Basic Pitch (Spotify, Apache-2.0) berjalan di perangkat, mengubah audio jadi nada, lalu chord dikenali dari nada itu, termasuk 7th/sus/dim/aug. Bisa memakan beberapa menit; tidak ada audio yang dikirim ke server. Bila model gagal dimuat, app memakai mode cepat (lebih kasar).
- **Bentuk gitar**: dari chords-db (banyak posisi, nomor jari), lihat NOTICE.md.

## Pasang di iPhone/iPad
Buka alamat situs di Safari → Bagikan → **Add to Home Screen**.

## Batasan yang jujur
- Analisis otomatis dari link YouTube tidak ada: audionya tidak boleh/bisa diunduh. Opsinya chart teks atau rekaman lewat mikrofon.
- Nada real time: bass cukup akurat (satu nada per waktu); piano hanya perkiraan kasar (polifonik). Gitar tetap per chord.
- Akurasi Pro diukur hanya pada audio sintetis (gitar+bass+vokal+drum, 6 lagu): chord persis ±82% pada data uji yang tidak ikut disetel (cara lama ±71%); transisi singkat aug/dim baru separuh tertangkap. Musik asli belum diukur dan kemungkinan lebih rendah. Chord bertanda `?` kurang diyakini; ketuk ✎ Ubah chord ini untuk memilih alternatif.
- Transpose hanya mengubah chord yang ditampilkan, bukan nada audionya.
- Waktu lirik LRCLIB mengikuti rekaman studio; gunakan tombol Geser bila video berbeda.
- Data (lagu, chord, file audio) tersimpan di browser perangkat itu saja.

## Pengembangan
Situs statis tanpa build. Jalankan `python3 -m http.server` di folder ini.
