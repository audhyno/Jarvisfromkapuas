# PRODUCT REQUIREMENTS DOCUMENT (PRD) — REVISI UI/UX DESAIN
## J.A.R.V.I.S. — Executive & Market Intelligence
**Standar Arsitektur:** ZettBOT by Zettbos (2-Zona) & UI-Taste Anti-UI-Slop Playbook  
**Target Platform:** Web App / AI Studio Preview (Google Gemini Applet)  
**Tujuan Utama:** Transformasi visual dari template kaku ala "AI Sci-Fi Slop" menjadi "Executive Bloomberg/Raycast Grade Interface" yang natural, adem di mata, dan ergonomis — **100% Mempertahankan Seluruh Fitur Eksisting**.

---

# ==============================================================================
# ZONA ATAS: SPESIFIKASI KEBUTUHAN PRODUK (BLUEPRINT REVISI UI/UX)
# ==============================================================================

## 1. Problem Statement & Evaluasi Kritis (Audit UI-Taste)
Aplikasi J.A.R.V.I.S. saat ini memiliki kapabilitas fitur yang sangat kaya (Gemini Live Audio/Video Bridge, Market Pulse IDX, Private Executive Chat dengan histori multi-sesi, dan Strategy Toggles). Namun, antarmuka saat ini mengalami masalah **Aesthetic & Cognitive Fatigue**:
- **Harsh Neon & Contrast Strain:** Menggunakan background pitch-black/harsh navy yang dipadukan dengan garis border cyan terang berulang-ulang (`box-in-a-box nesting`). Hal ini melelahkan mata jika dilihat lebih dari 10 menit.
- **Redundant Actions (Habitual Slop):** Ditemukan tombol duplikat (misal: tombol `+ Chat Baru` ada dua buah di dalam ruang pandang berjarak kurang dari 100px).
- **Text Readability Fail:** Teks respons J.A.R.V.I.S. di chat ditampilkan sebagai satu blok teks padat tanpa hirarki tipografi (tanpa markdown spacing, tanpa bold header, line-height terlalu sempit).
- **Clipped Critical Financial Data:** Nama perusahaan emiten di sidebar terpotong elipsis (`...`) secara canggung (misal: `PT Bank Mandiri (Persero) ...`).
- **Input Fragmentation:** Ada baris "Speak Prompt to Live Session" terpisah di atas dan form input chat di bawah, membuat pengguna bingung harus mengetik di mana.

---

## 2. Matriks Garansi Fitur 100% (Zero Feature Loss)
Seluruh fungsionalitas berikut **DILARANG DIHAPUS**, hanya ditata ulang agar posisinya harmonis:

| No | Modul / Fitur Eksisting | Komponen yang Dipertahankan | Status Desain Baru |
| :--- | :--- | :--- | :--- |
| 1 | **Header & Navigasi** | Logo `J.A.R.V.I.S.`, 4 Tab: `Command Center`, `IDX & Crypto`, `Position Calculator`, `Executive Suite`, Status badge: `Voice & Camera Active`. | Segmented Control Nav yang sleek dengan indikator halus. |
| 2 | **Live Voice & Camera Bridge** | Label `Gemini 3.8 Live Voice & Optical Camera Bridge`, Status `Audio Active (16kHz In / 24kHz Out)`, Waveform animasi, Dropdown Voice `Puck (British Wit)`, Tombol `Enable Camera`, `Mic Live`, `End Link`, `Hide`, serta kutipan live transcript. | Dynamic Capsule / Executive Ribbon dengan micro-controls yang ergonomis. |
| 3 | **Live Command Prompt** | Input `Ask J.A.R.V.I.S. out loud (includes live camera frame if Camera is On)...` dan tombol `Transmit to Live`. | Integrated Quick Dispatch Bar dengan visual micro-interaction dan shortcut indicator. |
| 4 | **Sub-Header Status** | Indikator IHSG `5,446.74 (+1.09%)`, Cloud Sync `Tersimpan di Cloud (dudeaudhyno@gmail.com)`, 3 Mode Toggle: `Live Search`, `Deep Strategy`, `Instant Reflex`. | Executive Meta Ribbon: status sync rapi, toggle chips modern dengan SVG icon. |
| 5 | **Sidebar Histori Chat** | Header `Histori Chat (N)`, Daftar sesi (judul, kutipan terakhir, badge jumlah pesan, timestamp jam), aksi `Edit`, `Pin`, `Delete`, serta tombol `Tutup Histori`. | Collapsible Drawer halus, hover reveal actions, anti-clutter. |
| 6 | **Chat Stream & Output** | Model badge `gemini-1.5-flash + Google Search`, judul percakapan, bubble percakapan pengguna & asisten, timestamp WIB. | Full Markdown Typography (headers, bullet points, code blocks bersudut rapi, contrast 4.5:1). |
| 7 | **TradingView Live Pulse** | Header IHSG, tombol `Full Radar`, 8 Emiten IDX (`BBCA`, `BBRI`, `BMRI`, `BBNI`, `TLKM`, `BREN`, `AMMN`, `ASII`) lengkap dengan harga & % perubahan, link `id.tradingview.com`, dan tombol `Open Lot Sizer`. | Tabular Financial Data List: angka menggunakan `tabular-nums`, badge pil lembut (+ hijau emerald / - merah rose), nama emiten bertingkat rapi. |

---

## 3. Sistem Desain Baku (Design Tokens: "Executive Slate & Obsidian")
Gantikan warna cyan neon yang silau dengan palet warna natural eksekutif standar Bloomberg Modern / Raycast:

### A. Palet Warna (Color System)
- **Base Canvas (Latar Belakang):** `#0a0e17` (Deep Obsidian — adem, tanpa silau neon)
- **Surface Level 1 (Card & Containers):** `#111827` (Slate 900)
- **Surface Level 2 (Inner Boxes / Input Fields):** `#1a2234` (Navy Slate)
- **Surface Hover:** `#222f46`
- **Border Default:** `rgba(255, 255, 255, 0.08)` (Halus, menghilangkan kesan kotak kaku bertumpuk)
- **Border Focus / Active:** `#3b82f6` (Sapphire Blue)
- **Text Primary:** `#f8fafc` (Slate 50 — kontras tinggi dan tajam)
- **Text Secondary:** `#94a3b8` (Slate 400 — keterangan subjudul)
- **Text Muted:** `#64748b` (Slate 500 — timestamp & metadata)
- **Finance Profit (Green):** `#10b981` (Emerald) | Background Pill: `rgba(16, 185, 129, 0.12)`
- **Finance Loss (Red):** `#f43f5e` (Rose) | Background Pill: `rgba(244, 63, 94, 0.12)`
- **Accent Primary (Action):** `#2563eb` (Royal Blue) hover ke `#1d4ed8`

### B. Tipografi & Hierarki
- **Font Utama:** Inter, Plus Jakarta Sans, atau SF Pro Display (sans-serif modern).
- **Tabular Figures (Wajib untuk Data Saham & Angka):** `font-variant-numeric: tabular-nums` agar digit angka sejajar vertikal saat bergerak.
- **Line Height Teks Chat:** `1.6` hingga `1.7` dengan jarak antar-paragraf `12px` (menghapus tumpukan teks rapat).

### C. Elevasi & Sudut (Corner Radius)
- **Radius Kartu Utama:** `12px` (`rounded-xl`)
- **Radius Tombol & Input:** `8px` (`rounded-lg`)
- **Radius Badge & Status Pil:** `9999px` (`rounded-full`)
- **Bayangan (Shadow):** `0 4px 20px -2px rgba(0, 0, 0, 0.4)` (Deep soft shadow alami, bukan garis tepi neon tebal).

---

## 4. Rekayasa Tata Letak & Perbaikan Komponen (Sebelum vs Sesudah)

### Komponen 1: Gemini Live Voice & Optical Camera Bridge
* **Masalah Lama:** Kotak horizontal tebal dengan tombol bertebaran acak, waveform warna cyan kaku, dan subtitle percakapan yang terpotong jelek.
* **Solusi Desain Baru (The Live Capsule):**
  - Buat sebagai bilah dinamis terpadu setinggi ~56px–64px dengan latar kaca gelap (`backdrop-blur-md bg-slate-900/80 border border-white/10`).
  - **Sisi Kiri:** Indikator radio audio dengan titik emerald berkedip lembut (*pulse*), badge teks `Gemini 3.8 Live`, dan mikro-label `16kHz In / 24kHz Out`.
  - **Tengah:** Waveform audio visualizer dengan bar bersudut bulat (*rounded caps*) beranimasi lembut saat suara aktif.
  - **Sisi Kanan (Action Cluster):** Dropdown pilihan suara (`Puck - British Wit`) bergaya ringkas, tombol `Enable Camera` dan `Mic Live` menggunakan ikon SVG bersih, tombol `End Link` berupa pill merah lembut, dan tombol `Hide` (ikon chevron untuk minimize).
  - **Transcript Ticker:** Di bawah capsule, teks kutipan terakhir J.A.R.V.I.S. ditampilkan dalam satu baris dengan efek teks fade elegan dan opsi expand jika ingin membaca utuh.

### Komponen 2: Baris Status (IHSG, Cloud Sync & Mode Strategy)
* **Masalah Lama:** Teks "Tersimpan di Cloud" berwarna hijau stabilo menyilaukan dan merusak fokus; tombol mode strategi tidak memiliki wadah yang jelas.
* **Solusi Desain Baru:**
  - Letakkan di atas chat sebagai **Executive Toolbar**:
    - **Kiri:** Ticker IHSG ringkas: `IHSG 5,446.74` disertai badge hijau `+1.09%`.
    - **Tengah:** Status sync cloud yang anggun: ikon awan SVG + titik hijau micro + `Tersimpan (dudeaudhyno@gmail.com)` dengan warna Slate 400 (tidak mencolok, tapi terbaca jelas).
    - **Kanan (Mode Switcher):** Dibuat sebagai satu grup segmented control yang elegan: `[ ⚡ Live Search ]` `[ 🧠 Deep Strategy ]` `[ ⚡ Instant Reflex ]`. Mode aktif diberi latar Sapphire Blue lembut dengan teks putih.

### Komponen 3: Area Chat & Histori (Private Executive Chat)
* **Masalah Lama:**
  - Ada dua tombol `+ Chat Baru` di panel yang sama.
  - Teks pesan dari bot bertumpuk tanpa format markdown (seperti raw console log).
  - Tombol aksi histori (edit, pin, delete) bertumpukan dengan teks 184 pesan.
* **Solusi Desain Baru:**
  - **Eliminasi Redundansi:** Cukup sediakan SATU tombol `+ Chat Baru` utama di pojok atas panel chat.
  - **Histori Chat (Collapsible Sidebar):**
    - Item riwayat chat dibuat seperti daftar email/inbox modern: Judul sesi bold, kutipan pesan terakhir 1 baris, badge `184 pesan` berupa chip minimalis, dan timestamp di kanan atas.
    - Ikon `Pin`, `Edit`, `Hapus` disembunyikan secara default dan hanya muncul saat kursor mengarah (*hover reveal*) ke item tersebut.
  - **Chat Message Feed (Keterbacaan Human-Crafted):**
    - Pesan Pengguna: Bubble kanan dengan aksen slate halus (`bg-slate-800/90 text-slate-100 border border-white/5`).
    - Pesan J.A.R.V.I.S.: Bubble kiri dengan header model badge transparan `gemini-1.5-flash + Google Search • 13:20 WIB`.
    - Format Teks Otomatis: Wajib dirender dengan parser Markdown yang rapi:
      * Judul menggunakan bobot tebal dengan jarak atas yang cukup.
      * Poin-poin menggunakan *bullet list* rapi.
      * Snippet kode / tools (Python, Scrapy, BeautifulSoup) diletakkan di dalam container monospace dengan tombol "Salin Kode" (Copy).

### Komponen 4: Input Prompt Bar (Live Dispatch & Chat Input)
* **Masalah Lama:** Ada input terpisah di atas chat ("Speak Prompt to Live Session") dan input chat di bawah, menciptakan kebingungan interaksi.
* **Solusi Desain Baru:**
  - Satukan fungsionalitas input menjadi **Unified Command Input Bar** di dasar chat box:
    - Di sisi kiri input: Tombol toggle cepat untuk memilih target pengiriman (`[ Transmit to Live ]` atau `[ Kirim ke Chat ]`).
    - Placeholder cerdas: `Ketik pesan atau instruksi suara untuk J.A.R.V.I.S. (Shift + Enter untuk baris baru)...`.
    - Sisi kanan: Tombol `Kirim / Transmit` dengan ikon panah SVG modern dan indikator hotkey `Enter`.

### Komponen 5: Sidebar Kanan (TradingView Live Pulse)
* **Masalah Lama:** Nama perusahaan terpotong jelek (`PT Bank Mandiri (Persero) ...`), angka perubahan harga tidak sejajar, tampilan terkesan kaku.
* **Solusi Desain Baru (Anti-Teks Kepotong):**
  - **Header:** Judul `TradingView Pulse` dengan ikon radar live berdenyut halus, tombol `Full Radar` dengan gaya *ghost button* yang rapi.
  - **Daftar Saham (8 Emiten):**
    - Terapkan aturan Zettbot: *Baris Gendut yang Rapih*. Jangan potong nama perusahaan dengan titik tiga!
    - Kolom Kiri: Kode ticker tebal (`IDX: BBCA`) di atas, lalu nama lengkap di bawahnya dengan teks kecil Slate 400 (`PT Bank Central Asia Tbk`). Jika nama panjang, biarkan membungkus 2 baris dengan rapi (`wrap multi-tier`).
    - Kolom Kanan: Harga nominal tebal (`Rp 5,125`) dengan font tabular, dan persentase perubahan di dalam pill badge elegan (`-0.97%` merah rose halus atau `+13.54%` hijau emerald).
    - Berikan efek *hover* lembut pada setiap baris saham dengan perubahan warna latar belakang halus (`hover:bg-slate-800/40 cursor-pointer`).
  - **Footer:** Tombol tautan `id.tradingview.com` dengan ikon panah diagonal eksternal, dan tombol `Open Lot Sizer` dengan modal trigger yang jelas.

---

# ==============================================================================
# ZONA BAWAH: MASTER CONTEXT & INSTRUKSI INTEGRASI AI STUDIO
# ==============================================================================

## 1. Master Context & Aturan State Sistem (Living Context)
- **Framework Target:** HTML5, Modern Vanilla CSS / Tailwind-compatible Utility Classes, Vanilla JS.
- **State Navigasi:** 
  - `activeTab`: `'command-center'` | `'idx-crypto'` | `'position-calc'` | `'executive-suite'`
- **State Live Bridge:** 
  - `isLiveConnected`: boolean (default true)
  - `isCameraOn`: boolean (default false)
  - `isMicActive`: boolean (default true)
  - `isBridgeCollapsed`: boolean (default false)
  - `selectedVoice`: string (default `'Puck (British Wit)'`)
- **State Chat & Strategy:**
  - `activeStrategy`: `'live-search'` | `'deep-strategy'` | `'instant-reflex'`
  - `isHistoryOpen`: boolean (default true)
  - `sessions`: array of session objects (ID, title, count, timestamp, pinned)
- **Data Saham (Live Watchlist):**
  - 8 Ticker IDX: `BBCA` (Rp 5.125 / -0.97%), `BBRI` (Rp 2.018 / +0.34%), `BMRI` (Rp 3.860 / +0.26%), `BBNI` (Rp 3.428 / +0.29%), `TLKM` (Rp 2.218 / +0.45%), `BREN` (Rp 2.278 / -2.10%), `AMMN` (Rp 4.890 / +13.54%), `ASII` (Rp 4.570 / +2.70%).

---

## 2. PROMPT SIAP PAKAI UNTUK DI-COPY KE AI STUDIO
Salin seluruh teks prompt di bawah ini langsung ke chat/instruksi AI Studio Anda untuk melakukan perombakan UI/UX secara otomatis:

```markdown
Tolong revisi tampilan UI/UX aplikasi J.A.R.V.I.S. — Executive & Market Intelligence ini agar terlihat jauh lebih natural, ramah di mata, elegan, dan berkelas eksekutif (Executive Dark Theme ala Raycast/Linear), TANPA MENGHILANGKAN SATU FITUR PUN YANG SUDAH ADA.

PANDUAN REVISI UI/UX DETAIL:

1. PALET WARNA & SUASANA (ANTI-AI SLOP):
- Ubah background dasar dari hitam pekat/cyan silau menjadi Deep Obsidian (#0a0e17) yang nyaman di mata untuk pemakaian berjam-jam.
- Permukaan kartu (cards) gunakan warna Slate Gelap (#111827) dengan garis border transparan sangat tipis (rgba(255, 255, 255, 0.08)), BUKAN border biru neon tebal.
- Warna teks utama: Slate White (#f8fafc), teks sekunder: Slate Gray (#94a3b8).
- Aksen keuangan: Gunakan Emerald (#10b981) untuk angka hijau/profit dan Rose (#f43f5e) untuk angka merah/minus, keduanya di dalam badge pil lembut transparan (bukan teks polos).

2. PERBAIKAN HEADER & LIVE BRIDGE BANNER:
- Navbar atas: Tata tab [Command Center], [IDX & Crypto], [Position Calculator], [Executive Suite] menggunakan gaya Segmented Control modern yang rapi.
- Banner "Gemini 3.8 Live Voice & Optical Camera Bridge": Buat seperti Capsule Ribbon yang ringkas dan elegan.
  * Pertahankan SEMUA kontrol: Audio status (16kHz In / 24kHz Out), animasi waveform audio, dropdown Voice (Puck - British Wit), tombol Enable Camera, Mic Live, End Link, dan Hide.
  * Teks respon live J.A.R.V.I.S. jangan dipotong kasar, beri wadah teks streaming yang proporsional.

3. INTEGRASI PROMPT BAR & MODE TOGGLE:
- Buat toolbar status yang seimbang: IHSG ticker di kiri, status Cloud Sync yang adem (ikon awan + dudeaudhyno@gmail.com) di tengah, dan 3 tombol mode strategi [Live Search], [Deep Strategy], [Instant Reflex] di kanan dalam satu grup tombol modern.
- Baris input prompt "Speak Prompt to Live Session" / "Transmit to Live" integrasikan secara harmonis dengan area chat utama agar tidak ada kesan dua input yang saling berebut perhatian.

4. AREA CHAT & HISTORI (KETERBACAAN MAKSIMAL):
- Hapus duplikasi tombol: cukup ada 1 tombol "+ Chat Baru" yang jelas.
- Histori chat: Buat list yang bersih dengan badge jumlah pesan dan timestamp rapi; tombol aksi (Edit, Pin, Delete) gunakan hover-reveal agar tidak sesak. Sediakan tombol "Tutup/Buka Histori" yang halus.
- Bubble chat J.A.R.V.I.S.: WAJIB mendukung rendering Markdown yang rapi (paragraf berjarak longgar, line-height 1.6, poin bullet, dan format kode blok terstruktur). Jangan biarkan teks panjang menjadi dinding teks mentah yang rapat.

5. SIDEBAR TRADINGVIEW LIVE PULSE:
- Pertahankan seluruh 8 emiten IDX (BBCA, BBRI, BMRI, BBNI, TLKM, BREN, AMMN, ASII), link id.tradingview.com, tombol Full Radar, dan tombol Open Lot Sizer.
- Terapkan "Baris Gendut yang Rapih": Nama perusahaan TIDAK BOLEH terpotong elipsis (...). Tampilkan ticker tebal di baris atas dan nama perusahaan lengkap di bawahnya.
- Angka harga dan persentase gunakan font tabular (tabular-nums) agar digit sejajar rapi secara vertikal.

Pastikan kode JavaScript, event listener, audio bridge, dan semua logika yang sudah berfungsi tetap berjalan normal 100%. Hanya perbarui CSS styling, tata letak HTML, dan struktur hirarki visualnya!
```

---

## 3. Checklist Verifikasi Pasca-Revisi (Self-Check Quality Floor)
- [ ] Apakah warna latar terasa sejuk dan tidak menyilaukan saat dibaca di ruangan gelap?
- [ ] Apakah seluruh 8 saham di TradingView Live Pulse terbaca nama dan angkanya tanpa ada teks terpotong?
- [ ] Apakah tombol duplikat "+ Chat Baru" sudah dieliminasi menjadi satu tombol utama?
- [ ] Apakah seluruh kontrol Gemini Live (Mic, Kamera, Voice selector, End Link, Waveform) tetap ada dan berfungsi normal?
- [ ] Apakah bubble teks percakapan di chat memiliki spasi paragraf yang nyaman dibaca (*scannable*)?
- [ ] Apakah seluruh data angka finansial sejajar rapi (*tabular numbers*)?
