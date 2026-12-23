# Ngulik Lagu

Web app (PWA) untuk belajar lagu di iPad/iPhone: chord, tampilan piano / gitar / bass, lirik, slowdown, loop, dan transpose.

## Cara pakai
- **Link YouTube / YouTube Music**: video diputar lewat pemutar resmi (slowdown 0.25×–1×, loop A–B). Audionya tidak bisa dianalisis, jadi chord diisi dengan menandai saat lagu berjalan atau menempel `m:ss Chord`.
- **Upload audio** (MP3/M4A/WAV milik sendiri): chord mayor/minor dideteksi otomatis di perangkat (tanpa server), lalu bisa dikoreksi.
- **Lirik**: dicari otomatis dari [LRCLIB](https://lrclib.net), atau ditempel manual (format LRC untuk lirik berjalan).
- Tombol **Piano / Gitar / Bass / Lirik** menyalakan atau mematikan tiap tampilan. **Mode pemula** menyederhanakan chord (mis. Am7 → Am).

## Pasang di iPhone/iPad
Buka alamat situs di Safari → Bagikan → **Add to Home Screen**.

## Batasan yang jujur
- Deteksi otomatis hanya mayor/minor; akurasi pada musik asli lebih rendah daripada tes sintetis. Anggap hasilnya draf.
- Transpose hanya mengubah chord yang ditampilkan, bukan nada audionya.
- Waktu lirik LRCLIB mengikuti rekaman studio; gunakan tombol Geser bila video berbeda.
- Data (lagu, chord, file audio) tersimpan di browser perangkat itu saja.

## Pengembangan
Situs statis tanpa build. Jalankan `python3 -m http.server` di folder ini.
