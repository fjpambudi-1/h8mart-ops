# 01 · BRD Ringkas + Process Map As-Is / To-Be · H8Mart Quick-Commerce Ops

**Nama:** Fajar Pambudi

## 1. BRD Ringkas

| Item | Isi | Sumber |
| --- | --- | --- |
| **Masalah bisnis** | 1. **Stok tidak sinkron:** Sinkronisasi stok dari Merchant Stock API sering terlambat (data awal basi 6 jam) atau gagal diam-diam, sehingga pelanggan memesan barang yang habis. Di data seed 90 hari terdapat 152 order batal karena `stok_habis`, dan pada hari data terakhir (`2026-12-08`) merchant `M003` (Warung Mitra Bekasi) mengalami 9 batal/gagal dari 15 order (60%) dengan 8 kasus akibat `stok_habis`.<br>2. **Kompensasi SLA 30 menit manual:** Dari 11.715 pengantaran 90 hari, 1.195 terlambat (>30 menit, ~398 kasus/bulan; SLA kemarin turun ke 82,84%). Voucher kompensasi masih dikelola manual di spreadsheet.<br>3. **Refund order gagal manual & rawan ganda:** Terdapat 822 order batal/gagal dalam 90 hari (~274 kasus/bulan). Tim Finance memproses refund manual sehingga lambat dan rentan terbayar dua kali.<br>4. **Beban CS untuk pertanyaan merchant:** Merchant sering menanyakan penyebab order batal/SLA ke CS, dan CS harus menarik data manual dari database.<br>5. **Minim visibilitas kegagalan (reliability):** Tidak ada alert, dead-letter, maupun heartbeat monitoring saat sinkronisasi stok atau digest pagi berhenti diam-diam maupun melambat. | README Bagian 1 (*Skenario*), `seed/02-seed-data.sql`, dan query verifikasi PostgreSQL `core.orders` / `core.deliveries` (`hari_data_terakhir = 2026-12-08`). |
| **Tujuan & ukuran keberhasilan (angka)** | 1. Sinkronisasi stok 12 merchant berjalan otomatis setiap 15 menit tanpa duplikat (`count(*) = 205` baris unik) dan order untuk stok 0 langsung ditolak HTTP `409` (< 2 detik).<br>2. 100% kompensasi keterlambatan (`delivery.late`) dan refund kecil (`<= Rp150.000`) terbit otomatis tepat sekali (`Idempotency-Key`, 0 double refund).<br>3. 100% refund besar (`> Rp150.000`) melalui persetujuan eksplisit Tim Finance di grup Telegram.<br>4. ≥ 80% pertanyaan faktual merchant dijawab otomatis oleh Asisten AI melalui tool MCP read-only; 100% pertanyaan kompensasi/prediksi/aksi tulis/injeksi dieskalasi ke tiket CS.<br>5. 100% kegagalan permanen tercatat di `ops.dead_letter`, alert terkirim ke grup Tim Ops dengan business key < 1 menit, dan heartbeat dipantau Uptime Kuma. | README Bagian 1 (*Hasil akhir yang harus bisa ditunjukkan*), `guide/tasks.md`, dan target operasional H8Mart. |
| **Stakeholder & actor** | • **Tim Ops H8Mart** (penerima digest pagi 07.00 WIB, alert kegagalan, alert perlambatan, dan laporan stok habis baru di grup `H8Mart Tim Ops`).<br>• **Tim Finance H8Mart** (pemberi keputusan Approve/Decline untuk refund besar > Rp150.000 di grup `H8Mart Tim Finance`).<br>• **Tim CS H8Mart** (penindak lanjut tiket eskalasi AI di `ops.tickets` dan grup `H8Mart Tim CS`).<br>• **12 Merchant Mitra** (`M001`–`M012` di Jakarta Selatan, Tangerang, Bekasi) sebagai penanya ke Asisten AI.<br>• **Pelanggan H8Mart** (800 pelanggan) penerima respon checkout, voucher, dan notifikasi refund.<br>• **Sistem internal/eksternal:** PostgreSQL `h8mart`, Merchant Stock API, Payment API, Notification API, OpenAI API (`gpt-6-luna`), Bot Telegram `@h8mart_fjp_ops_bot`, Uptime Kuma. | README Bagian 1 & 3, `data-contract.md`, `guide/telegram-bot.md`. |
| **Volume & frekuensi** | • 12 merchant, 30 produk katalog, 205 pasangan stok aktif.<br>• Sinkron stok: tiap 15 menit = 96 run/hari (~2.880 run/bulan; 12 panggilan API/run).<br>• Digest harian: 1x/hari pukul 07.00 WIB (~30 run/bulan).<br>• Order masuk: 12.540 order / 90 hari ≈ **4.180 order/bulan** (~139 order/hari; 162 order pada `2026-12-08`).<br>• Pengantaran terlambat: 1.195 / 90 hari ≈ **398 kasus/bulan**.<br>• Order batal/gagal: 822 / 90 hari ≈ **274 kasus/bulan**.<br>• Pertanyaan merchant ke CS/AI: asumsi **180 pertanyaan/bulan** (~15 pertanyaan/merchant/bulan). | Query PostgreSQL 90 hari (`core.orders`, `core.deliveries`); pertanyaan merchant = asumsi (Bagian 6). |
| **Aturan bisnis BR1** | **Validasi & sinkronisasi stok:** Stok disinkronkan tiap 15 menit via Merchant Stock API dengan retry 3x per merchant; merchant yang gagal permanen dicatat ke `ops.dead_letter` tanpa menghentikan merchant lain. Saat checkout (`order.created`), order dengan stok tidak cukup ditolak (`409`), sisa stok `<= 3` diterima dengan peringatan `stok_menipis`, dan event ganda tidak boleh membuat baris order ganda. | `guide/wf1-stock-sync-order-intake.md`, `data-contract.md`. |
| **Aturan bisnis BR2** | **Kebijakan kompensasi & refund idempotent:** `delivery.late` 10–29 menit mendapat voucher otomatis Rp15.000; `>= 30` menit mendapat Rp30.000. `order.failed` hanya direfund jika `payment_status = 'captured'` dengan nominal persis `core.orders.total_amount`: `<= Rp150.000` otomatis (`approved_by = auto`), `> Rp150.000` wajib approval Tim Finance. Semua panggilan Payment API wajib mengirim `Idempotency-Key` unik per order. | `guide/wf4-compensation-refund.md`, `data-contract.md` Bagian 2 & 4.2. |
| **Aturan bisnis BR3** | **Batasan Asisten AI & isolasi akses:** Asisten AI hanya boleh membaca data melalui MCP Server (role PostgreSQL `mcp_reader` read-only) khusus untuk `merchant_id` terautentikasi (dari webhook sistem atau allowlist `ops.telegram_merchants`). Catatan pelanggan & pertanyaan diperlakukan sebagai data tidak tepercaya; pertanyaan finansial/kompensasi, perubahan data, prediksi, confidence `< 0,7`, atau error AI wajib dieskalasi ke `ops.tickets` dan grup Tim CS. | `guide/wf2-merchant-data-tools.md`, `guide/wf3-ai-merchant-assistant.md`, `data-contract.md` Bagian 1 & 5. |
| **Dalam scope automasi** | Lima workflow utama (`WF1`–`WF5`) + `WF3b` chat Telegram pada n8n self-hosted (`2.44.7`), integrasi PostgreSQL (`core.*`/`ops.*`), Mock API (Stock, Payment, Notification), MCP Server/Client, OpenAI `gpt-6-luna`, Bot Telegram 3 grup tim + chat pribadi, Uptime Kuma heartbeat, dan dokumentasi proposal & readiness. | README Bagian 3 & `guide/tasks.md`. |
| **Di luar scope (saat ini)** | Integrasi WhatsApp Business API (memerlukan verifikasi Meta), voice note ElevenLabs, perubahan harga/stok oleh AI secara langsung, penugasan kurir otomatis, serta integrasi ERP/akuntansi pihak ketiga di luar Mock Payment API. | README Bagian 3 (*Eksplorasi opsional*). |

## 2. Process Map As-Is (Proses Manual Hari Ini)

Proses manual saat ini bergantung pada pengecekan spreadsheet, penarikan query ad-hoc oleh CS/Ops, dan persetujuan refund manual tanpa idempotency maupun monitoring kegagalan:

```mermaid
---
config:
  look: classic
  flowchart:
    subGraphTitleMargin:
      top: 12
      bottom: 12
---
flowchart TD
    START([START: Aktivitas Harian H8Mart]) --> P1[P1: Stok merchant disinkron ad-hoc / terlambat 6 jam]
    P1 --> P2[P2: Pelanggan checkout di aplikasi tanpa cek stok segar]
    P2 --> D1{D1: Stok fisik di merchant tersedia?}
    D1 -- Ya --> P3[P3: Kurir mengantar pesanan ke pelanggan]
    D1 -. Tidak .-> E1[E1: Order gagal/batal manual -> pelanggan kecewa]
    P3 --> D2{D2: Pengantaran <= 30 menit?}
    D2 -- Ya --> P4[P4: Order selesai, Ops rekap laporan harian manual]
    D2 -. Tidak .-> P5[P5: Tim Ops input kompensasi voucher manual di spreadsheet]
    E1 --> P6[P6: Tim Finance proses refund manual -> rawan bayar ganda]
    P6 --> P7[P7: Merchant tanya CS alasan batal -> CS tarik data manual]
    P5 --> P4
    P7 --> END([END: Laporan lambat, error & outage tak terdeteksi])
    P4 --> END
    linkStyle default stroke-width:3px
    classDef navy fill:#1C4587,stroke:#1C4587,color:#FFFFFF
    classDef orange fill:#F06634,stroke:#F06634,color:#FFFFFF
    class START,END orange
    class P1,P2,P3,P4,P5,P6,P7,D1,D2,E1 navy
```

## 3. Process Map To-Be (Rancangan Automasi)

Rancangan automasi memisahkan keputusan deterministik (rule-based di WF1 & WF4), penalaran bahasa alami berbasis data read-only (titik AI di WF3 + WF2 MCP), titik keputusan manusia (Approval Tim Finance & Eskalasi Tim CS), serta jalur exception terpusat (Dead-Letter + WF5 Error Workflow + Uptime Kuma):

```mermaid
---
config:
  look: classic
  flowchart:
    subGraphTitleMargin:
      top: 12
      bottom: 12
---
flowchart TD
    T1([T1: Schedule 15 mnt & 07.00 WIB]) --> P1[WF1-A: Loop 12 Merchant + Retry 3x + Merge & Upsert Stok]
    P1 --> D2{D2: 0 baris / Durasi > 10s / KPI lewat ambang?}
    D2 -. Gagal permanen / 0 baris .-> E1[WF5: Dead-Letter + Alert Telegram Grup Tim Ops]
    D2 -- Normal --> P2[WF1-A/C: Heartbeat Kuma + Digest 07.00 via MCP WF2 ke Grup Ops]

    T2([T2: Webhook order.created]) --> D1{D1: Valid & Stok Cukup/Tipis/Habis?}
    D1 -- Habis --> E2[WF1-B: Tolak HTTP 409 Stok Habis]
    D1 -- Cukup / Tipis --> P3[WF1-B: Upsert Order Idempotent + Respon HTTP 200]

    T3([T3: Webhook delivery.late / order.failed]) --> D3{D3: Voucher otomatis atau Refund > Rp150.000?}
    D3 -- Voucher / Refund <= 150rb --> P4[WF4: Payment API + Idempotency-Key + Notifikasi]
    D3 -- Refund > 150rb --> H1[/H1 Manusia: Approval Tim Finance di Grup Telegram/]
    H1 -- Approve --> P4
    H1 -. Decline .-> P5[WF4: Tandai Rejected tanpa panggil Payment]
    P4 -. Payment Gagal 3x .-> E1

    T4([T4: Pertanyaan Merchant - Webhook / Telegram]) --> AI1[[AI WF3: Agent gpt-6-luna + MCP Tools WF2 Read-Only]]
    AI1 --> D4{D4 & D5: Data valid, confidence >= 0.7 & lolos guardrail?}
    D4 -- Ya --> P6[WF3: Balas Jawaban Terstruktur ke Merchant]
    D4 -. Tidak / Error AI / Injeksi .-> H2[/H2 Manusia: Buat Tiket ops.tickets + Kabari Grup Tim CS/]

    P2 --> END([END: Operasi Terpantau & Terkendali])
    P3 --> END
    P4 --> END
    P5 --> END
    P6 --> END
    H2 --> END
    E2 --> END
    E1 --> END

    linkStyle default stroke-width:3px
    classDef navy fill:#1C4587,stroke:#1C4587,color:#FFFFFF
    classDef orange fill:#F06634,stroke:#F06634,color:#FFFFFF
    classDef human fill:#FFF3E0,stroke:#F06634,stroke-width:3px,color:#1C4587
    classDef ai fill:#E8F0FE,stroke:#1C4587,stroke-width:3px,color:#1C4587
    class T1,T2,T3,T4,END orange
    class P1,P2,P3,P4,P5,P6,D1,D2,D3,D4,E1,E2 navy
    class H1,H2 human
    class AI1 ai
```

## 4. Tabel Translasi ke Automation Flow

| Kode | Langkah manual (as-is) | Elemen automation flow (n8n) | Nama node / workflow | Alasan (bukan sekadar mengulang nama node) |
| --- | --- | --- | --- | --- |
| T1 / P1 | Sinkronisasi stok ad-hoc sehingga data stok basi 6 jam | Schedule Trigger (15 mnt) + Loop Over Items (`batchSize=1`) + HTTP Request (`retryOnFail=3`) + Code + Merge + Postgres Upsert | `Jadwal Sinkron 15 Menit` -> `Loop Per Merchant` -> `Ambil Stok Merchant API` -> `Normalisasi Stok` -> `Gabungkan Katalog` -> `Upsert Stok` (WF1) | Batch size 1 mengisolasi retry per merchant (M004 pulih di percobaan ke-2, M009 gagal tanpa menghentikan 11 merchant lain); Merge memetakan SKU kecil ke `product_id` katalog; `ON CONFLICT DO UPDATE` mencegah duplikat (tetap 205 baris). |
| T2 / D1 | Pelanggan checkout barang yang ternyata habis | Webhook (Header Auth) + IF validasi + Postgres Cek Stok + Switch 3 cabang + Upsert Idempotent + Respond to Webhook | `Webhook order.created` -> `Event Valid?` -> `Cek Stok Order` -> `Routing Stok` -> `Catat Order` / `Respon 409 Stok Habis` (WF1) | Menolak order stok 0 secara real-time sebelum transaksi terlanjur dibayar pelanggan, memberi peringatan dini untuk stok tipis (`sisa <= 3`), dan `ON CONFLICT DO NOTHING` mencegah order ganda saat webhook terulang. |
| P2 / D2 | Tim Ops rekap laporan harian & cek anomali manual | Schedule Trigger (07.00 WIB) + Postgres KPI + IF Digest Kosong + MCP Client + Telegram Send Message | `Jadwal Digest 07.00 WIB` -> `Hitung KPI Harian` -> `Digest Kosong?` -> `Alasan Batal Teratas` -> `Kirim Digest Telegram` (WF1) | Menghilangkan rekap manual pagi, memakai `core.data_info.hari_data_terakhir` agar konsisten, memanfaatkan tool MCP WF2 secara deterministik, dan mendeteksi kegagalan diam-diam bila 0 order. |
| T3 / D3 | Ops/Finance membuat voucher di spreadsheet & memproses refund manual | Webhook + Postgres Ambil Order + Code Kebijakan + Switch + HTTP Payment (`Idempotency-Key`, Retry 3x) + Postgres `ops.*` | `Terima Event` -> `Ambil Order` -> `Tentukan Kebijakan` -> `Jenis Event?` -> `Panggil Payment Voucher` / `Panggil Payment Refund` (WF4) | Aturan nominal bersifat eksak dan finansial sehingga harus 100% deterministik; kombinasi tabel unik `idempotency_key` dan header `Idempotency-Key` menjamin voucher & refund hanya terbayar tepat sekali. |
| H1 | Persetujuan refund bernilai besar secara manual lewat chat bebas | Telegram **Send and Wait for Response** (`Approve Within Chat`, grup `H8Mart Tim Finance`) + IF Disetujui | `Minta Approval Finance` -> `Disetujui?` -> `Tandai Ditolak` / `Panggil Payment Refund` (WF4) | Menjaga kontrol tata kelola keuangan (human-in-the-loop) untuk refund `> Rp150.000` dengan tombol Approve/Decline satu ketukan di chat dan jejak audit jelas (`approved_by`, status `pending_approval`/`refunded`/`rejected`) di `ops.refund_actions`. |
| T4 / AI1 | CS menarik data manual saat merchant menanyakan performa | Webhook + Telegram Trigger (allowlist) + AI Agent (`gpt-6-luna`) + MCP Client Tool (WF2 `mcp_reader`) + Structured Output Parser | `Terima Pertanyaan` -> `Asisten Merchant` + `MCP Client Tool` (WF3), `MCP Server Trigger` + 3 `postgresTool` (WF2), `Cek Allowlist` (WF3b) | Pertanyaan merchant bervariasi dalam bahasa alami sehingga cocok ditangani AI Agent; pemisahan MCP Server dengan role `mcp_reader` memastikan AI hanya bisa membaca data terstruktur tanpa hak tulis ke database. |
| D4-D5 / H2 | Penanganan pertanyaan kompensasi/prediksi/keluhan sensitif | Code Evaluasi Guardrail + IF Lolos Guardrail + Error Fallback + Postgres `ops.tickets` + Telegram Grup CS | `Evaluasi Guardrail` -> `Lolos Guardrail?` / `Fallback: AI Gagal` -> `Buat Tiket CS` -> `Kabari Grup CS` (WF3) | Mencegah halusinasi AI, kebocoran data lintas merchant, dan janji kompensasi ilegal akibat prompt injection; saat model down, workflow tetap menjawab terstruktur lewat eskalasi CS. |
| E1 | Kegagalan sinkron/payment tidak terpantau | Error Trigger pusat + Code Ekstraksi Business Key + Telegram Grup Ops + Uptime Kuma Push + Stop and Error | `Error Trigger` -> `Susun Pesan Alert` -> `Kirim Alert Telegram` (WF5), `Catat Dead-Letter`, `Terlalu Lambat?`, `Heartbeat Uptime Kuma` (WF1/WF4) | Mengubah kegagalan diam-diam (outage 0 baris, digest kosong, cron mati, atau sinkron lambat) menjadi sinyal operasional terukur dengan `order_id`/`merchant_id` agar tim Ops cepat bertindak. |

## 5. Langkah yang Sengaja Tidak Diautomasi

| Langkah | Kenapa tetap manusia | Bentuknya di workflow |
| --- | --- | --- |
| **Persetujuan refund bernilai besar (`> Rp150.000`)** | Risiko kerugian finansial dan potensi kecurangan (fraud) tinggi bila dana besar keluar tanpa verifikasi manusia; juga memenuhi prinsip pemisahan kewenangan (segregation of duties). | WF4 mencatat `status = 'pending_approval'` di `ops.refund_actions`, mengirim permintaan ke grup **H8Mart Tim Finance**, dan menjeda eksekusi hingga Finance memilih Approve atau Decline (Wait node di lokal / Telegram Send and Wait di VPS HTTPS). |
| **Keputusan kompensasi merchant, aksi ubah harga/stok, dan prediksi bisnis** | Memerlukan kebijakan komersial, negosiasi, dan wewenang tulis yang tidak boleh diambil secara otonom oleh LLM karena rawan halusinasi atau prompt injection. | WF3 menahan jawaban lewat guardrail (`perlu_eskalasi = true`), membuat tiket terbuka di `ops.tickets`, dan mengirim detail tiket ke grup **H8Mart Tim CS** untuk ditangani agen CS. |
| **Investigasi & replay item `ops.dead_letter`** | Kegagalan permanen (seperti Merchant M009 terus HTTP 500 atau Payment down permanen) butuh verifikasi akar masalah bersama vendor/merchant sebelum di-replay agar tidak memicu loop error. | WF1 dan WF4 mencatat payload lengkap ke `ops.dead_letter` dengan `status = 'open'` dan mengirim alert ke grup **H8Mart Tim Ops**; replay dilakukan oleh Ops setelah gangguan eksternal pulih. |

## 6. Asumsi & Pertanyaan Terbuka

- **Asumsi volume pertanyaan merchant:** Karena tabel `core.orders` tidak mencatat log tiket CS historis, diasumsikan rata-rata 15 pertanyaan/merchant/bulan × 12 merchant = **180 pertanyaan/bulan** sebagai basis perhitungan ROI di `docs/02-desain-solusi-roi.md`.
- **Asumsi ambang kebijakan kompensasi & refund:** Ambang refund otomatis ditetapkan **Rp150.000** (konsisten memisahkan kasus kecil Rp80.000 dan kasus besar Rp224.000–Rp368.000), sedangkan voucher keterlambatan dibagi dua tier: 10–29 menit = Rp15.000 dan ≥ 30 menit = Rp30.000. Perlu konfirmasi final dari Finance & Ops sebelum diterapkan ke produksi riil.
- **Pertanyaan terbuka:** Apakah batas timeout persetujuan Finance (mis. 24 jam tanpa respon) perlu auto-eskalasi ke Lead Finance? Saat ini `ops.refund_actions` tetap berstatus `pending_approval` hingga diputuskan.
- **Pertanyaan terbuka:** Untuk merchant baru di luar `M001`–`M012`, apakah onboarding ke `ops.telegram_merchants` akan dibuatkan form internal Ops atau tetap dikelola lewat admin database?
