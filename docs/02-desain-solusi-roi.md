# 02 · Desain Solusi + Solution Fit + ROI · H8Mart Quick-Commerce Ops

**Nama:** Fajar Pambudi
**Workflow yang dibangun:** WF1 Stock Sync, Order Intake & Digest, WF2 Merchant Data Tools, WF3 Asisten AI Merchant (+ WF3b Chat Telegram), WF4 Kompensasi & Refund, WF5 Reliability & Monitoring

## 1. Arsitektur 5 Workflow

```mermaid
---
config:
  look: classic
  flowchart:
    subGraphTitleMargin:
      top: 12
      bottom: 12
---
flowchart LR
    S1([Schedule 15 mnt & 07.00 WIB]) --> WF1[WF1 Stock Sync, Order Intake & Digest]
    W1([Webhook POST /webhook/h8mart-order]) --> WF1
    W4([Webhook POST /webhook/h8mart-event]) --> WF4[WF4 Kompensasi & Refund]
    W3([Webhook POST /webhook/h8mart-asisten]) --> WF3[WF3 Asisten AI Merchant]
    TG3([Telegram Trigger - Allowlist]) --> WF3B[WF3b Chat Telegram]
    WF3B -->|POST internal| WF3

    WF1 -->|MCP Client HTTP Streamable| WF2[WF2 Merchant Data Tools - MCP Server]
    WF3 -->|MCP Client Tool| WF2
    WF2 -->|mcp_reader read-only| DB[(PostgreSQL h8mart)]
    WF1 -->|ops_writer| DB
    WF4 -->|ops_writer| DB
    WF3 -->|mcp_reader & ops_writer| DB

    WF1 --> API[[Mock API: Stock, Notify]]
    WF4 --> PAY[[Mock API: Payment Idempotent, Notify]]
    WF1 --> KUMA[[Uptime Kuma Push]]
    WF3 --> LLM[[OpenAI gpt-6-luna]]

    WF1 -->|Digest & Slow/Stockout Alert| TGOPS[[Telegram: Grup Tim Ops]]
    WF4 <-->|Approval > Rp150rb| TGFIN[[Telegram: Grup Tim Finance]]
    WF3 -->|Tiket Eskalasi| TGCS[[Telegram: Grup Tim CS]]

    WF1 -. Error .-> WF5[WF5 Error Workflow Pusat]
    WF2 -. Error .-> WF5
    WF3 -. Error .-> WF5
    WF4 -. Error .-> WF5
    WF5 -->|Alert + Business Key| TGOPS

    linkStyle default stroke-width:3px
    classDef navy fill:#1C4587,stroke:#1C4587,color:#FFFFFF
    classDef orange fill:#F06634,stroke:#F06634,color:#FFFFFF
    class S1,W1,W4,W3,TG3,API,PAY,KUMA,LLM orange
    class WF1,WF2,WF3,WF3B,WF4,WF5,DB,TGOPS,TGFIN,TGCS navy
```

### Kebijakan Rule-Based Eksplisit (WF1 & WF4)

| Domain | Aturan / Ambang | Aksi Sistem |
| --- | --- | --- |
| **Order Intake (WF1 Jalur B)** | `tersedia < diminta` (atau SKU tidak ada) | Tolak HTTP `409`, `alasan: stok_habis`, tidak mencatat order |
| **Order Intake (WF1 Jalur B)** | `tersedia >= diminta` dan `sisa <= 3` | Terima HTTP `200`, catat order idempotent + `peringatan: stok_menipis` |
| **Order Intake (WF1 Jalur B)** | `sisa > 3` | Terima HTTP `200`, catat order idempotent (`ON CONFLICT DO NOTHING`) |
| **Durasi Sinkron (WF1 Jalur A)** | `duration_ms > 10.000 ms` (10 detik) | Kirim alert `[SLOW]` ke grup **H8Mart Tim Ops**, tetap kirim heartbeat |
| **Voucher Telat (WF4)** | `minutes_late < 10` | Tidak diberi voucher (`skip`) |
| **Voucher Telat (WF4)** | `10 <= minutes_late < 30` (ringan, mis. `HM-SP-001` 12 mnt) | Voucher otomatis **Rp15.000**, `Idempotency-Key: voucher:{order_id}` |
| **Voucher Telat (WF4)** | `minutes_late >= 30` (berat, mis. `HM-SP-002` 40 mnt) | Voucher otomatis **Rp30.000**, `Idempotency-Key: voucher:{order_id}` |
| **Refund Order Gagal (WF4)** | `payment_status != 'captured'` (mis. `HM-SP-007` `unpaid`) | Tidak direfund (`skip_unpaid`), Payment API tidak dipanggil |
| **Refund Order Gagal (WF4)** | `payment_status = 'captured'` & `total_amount <= Rp150.000` (mis. `HM-SP-003` Rp80.000) | Refund otomatis sebesar `core.orders.total_amount`, `approved_by = auto`, `Idempotency-Key: refund:{order_id}` |
| **Refund Order Gagal (WF4)** | `payment_status = 'captured'` & `total_amount > Rp150.000` (mis. `HM-SP-004` Rp296.000, `HM-SP-005` Rp224.000) | Catat `pending_approval`, kirim approval ke grup **H8Mart Tim Finance**; bayar tepat sekali bila Approve, tandai `rejected` tanpa panggil Payment bila Decline |

## 2. Keputusan Pendekatan per Titik Keputusan (Rule-Based vs AI vs Manusia)

| Kode | Pertanyaan yang diputuskan | Jenis data | Pendekatan (rule-based / AI / manusia) | Alasan |
| --- | --- | --- | --- | --- |
| **D1** | Apakah stok cukup, menipis, atau habis untuk order ini? | Terstruktur (angka `qty` di `core.merchant_stock` vs `items[].qty` webhook) | **Rule-based** (SQL + Switch node WF1) | Keputusan biner/numerik eksak yang butuh latensi rendah (< 1 detik) dan konsistensi 100%; memakai AI justru lambat, mahal, dan berisiko salah hitung. |
| **D2** | Apakah cancel rate, SLA, jumlah baris sinkron, atau durasi sinkron melewati ambang? | Terstruktur (metrik agregat SQL & durasi milidetik) | **Rule-based** (SQL + IF node + Stop and Error di WF1/WF5) | Ambang batas (`rows = 0`, `total_orders = 0`, `duration_ms > 10000`, `cancel_rate > 10%`, `SLA < 90%`) terdefinisi jelas sehingga wajib deterministik agar tidak ada alarm palsu atau kegagalan lolos diam-diam. |
| **D3** | Berapa nominal voucher keterlambatan dan apakah refund butuh persetujuan? | Terstruktur (`minutes_late`, `payment_status`, `total_amount` di `core.orders`) | **Rule-based + Manusia** (Code/IF di WF4 + Approval Tim Finance untuk `> Rp150.000`) | Penentuan tier voucher dan ambang refund Rp150.000 harus deterministik dan dapat diaudit; namun eksekusi pencairan dana besar (`> Rp150.000`) tetap dipegang manusia (Tim Finance) demi kendali risiko finansial dan anti-fraud. |
| **D4** | Mengapa order merchant banyak batal kemarin? (dan pertanyaan performa merchant lainnya) | Semi-terstruktur & bahasa alami (pertanyaan bebas merchant + tabel KPI/alasan batal/stok via MCP) | **AI-driven** (AI Agent `gpt-6-luna` + MCP Client Tool read-only WF2) | Pola pertanyaan merchant beragam dalam bahasa sehari-hari dan perlu memilih kombinasi 1–3 tool data secara kontekstual lalu merangkumnya menjadi penjelasan humanis yang tetap berbasis angka faktual. |
| **D5** | Apakah jawaban AI layak dikirim ke merchant atau wajib dieskalasi ke CS? | Output JSON terstruktur (`confidence`, `perlu_eskalasi`, `data_dipakai`, teks `jawaban`) | **Rule-based Guardrail + Manusia** (Code/IF WF3 + Tim CS pada `ops.tickets`) | Model AI tidak boleh dipercaya menilai keamanannya sendiri secara penuh; guardrail deterministik memaksa eskalasi ke manusia (CS) jika `confidence < 0,7`, data kosong, terdeteksi janji kompensasi ilegal, atau terjadi kegagalan model/parser. |
| **D6** | Bagaimana penanganan kegagalan API berulang (transient vs permanen)? | Kode HTTP (500/503), jumlah percobaan, payload event | **Rule-based + Manusia** (Retry 3x otomatis -> Dead-Letter + Alert Ops) | Gangguan singkat (M004, Payment transient 503) selesai otomatis lewat retry; kegagalan permanen (M009, `HM-SP-099`) diisolasi ke `ops.dead_letter` agar manusia (Tim Ops) menginvestigasi akar gangguan sebelum replay. |

## 3. Estimasi ROI

Basis volume diambil dari data seed PostgreSQL 90 hari (`core.orders` = 12.540 order; `core.deliveries` terlambat = 1.195; order batal/gagal = 822) dibagi 3 bulan, dengan asumsi tarif tenaga operasional/CS/Finance di Jabodetabek sebesar **Rp50.000/jam** (~Rp8 juta/bulan untuk 160 jam kerja; kurs referensi **Rp16.000 / USD** per 9 Desember 2026).

| Komponen | Rumus / asumsi | Angka |
| --- | --- | --- |
| **Waktu manual menyusun laporan Ops harian** | 30 menit/hari × 30 hari/bulan = 15 jam/bulan (menarik SQL order, cancel rate, SLA, alasan batal & mengirim rekap) | **15,0 jam/bulan** |
| **Waktu CS per pertanyaan merchant** | Asumsi 15 pertanyaan/merchant/bulan × 12 merchant = 180 pertanyaan/bulan; 80% selesai oleh AI (144 kasus × 10 menit/kasus) | **24,0 jam/bulan** |
| **Waktu Ops/Finance per voucher & refund manual** | Voucher telat: 1.195 / 3 = 398 kasus/bln × 3 menit = 19,9 jam.<br>Refund order gagal: 822 / 3 = 274 kasus/bln (estimasi 75% `captured` ≈ 205 kasus/bln; otomatisasi menghemat rata-rata 5 menit/kasus untuk cek data, input payment & cegah ganda) = 17,1 jam. | **37,0 jam/bulan** |
| **Total jam kerja terhemat per bulan** | `15,0 + 24,0 + 37,0` jam/bulan | **76,0 jam/bulan** |
| **Biaya tenaga per jam (asumsi)** | UMR/rata-rata staf Ops, CS & Finance Jabodetabek (Rp8.000.000 / 160 jam) | **Rp50.000/jam** |
| **Penghematan biaya tenaga per bulan** | `76,0 jam × Rp50.000/jam` | **Rp3.800.000/bulan** |
| **Biaya LLM per bulan** | Dihitung dari **token riil eksekusi WF3** pada 10 kasus dev set (`evidence/wf3/04-dev-set-10-cases-and-injection.md`): total `29.545` input token & `1.719` output token → rata-rata **`2.955` input token & `172` output token** per pertanyaan (3.558–4.793 input token untuk kasus dengan panggilan MCP, ~1.678 input token untuk eskalasi cepat).<br>Proyeksi 180 pertanyaan/bulan: input `531.900` token + output `30.960` token. Dengan tarif acuan kelas efisien OpenAI `gpt-6-luna` per 9 Des 2026 (`openai.com/api/pricing`: input US\$0,25 / 1M, output US\$2,00 / 1M): `US$0,133 + US$0,062 = US$0,195/bln` (buffer 2x untuk skenario puncak = **US\$0,39/bln ≈ Rp6.240/bln**; uji lokal memakai Gemini 3.5 Flash Lite gratis di AI Studio). | **Rp6.240/bulan** (~US\$0,39) |
| **Biaya platform per bulan (rujuk Dokumen 03)** | Opsi terpilih: Self-hosted AWS EC2 Jakarta `t3.small` + EBS 20 GiB + IPv4 + backup + 2 jam/bln waktu admin (rincian di `docs/03-tco-deployment.md`: US\$25,52/bln infra ≈ Rp408.320 + Rp200.000 waktu admin) | **Rp608.320/bulan** |
| **Total biaya operasional otomasi per bulan** | `Rp608.320 + Rp6.240` | **Rp614.560/bulan** |
| **Net benefit per bulan & Payback** | **Net Benefit:** `Rp3.800.000 - Rp614.560` = **Rp3.185.440/bulan** (~Rp38,2 juta/tahun).<br>**Biaya implementasi awal (setup):** 24 jam engineer × Rp100.000/jam = Rp2.400.000.<br>**Payback period:** `Rp2.400.000 / Rp3.185.440` = **0,75 bulan (~23 hari)**. | **+Rp3.185.440/bln** · Payback **< 1 bulan** |

### Risiko ROI & Skenario Terburuk

1. **Risiko tingkat eskalasi AI tinggi (low deflection rate):** Jika banyak pertanyaan merchant di luar cakupan 3 tool MCP (mis. komplain kualitas kurir atau sengketa invoice), tingkat penyelesaian otomatis bisa turun dari 80% menjadi 40% sehingga penghematan CS berkurang separuh (-Rp600.000/bulan).
2. **Risiko lonjakan token LLM atau perubahan harga API:** Jika volume merchant bertambah 5x (60 merchant) dan rata-rata iterasi tool meningkat, biaya token bisa naik 10x; namun dengan pembatasan `maxIterations = 6`, allowlist Telegram, dan pemakaian model efisien, biaya LLM tetap < Rp100.000/bulan.
3. **Risiko beban pemeliharaan VPS/workflow meningkat:** Jika API merchant sering berubah skema sehingga butuh maintenance 6 jam/bulan (bukan 2 jam/bulan), biaya admin naik +Rp400.000/bulan.
4. **Skenario terburuk (Worst-Case):** Deflection AI hanya 40% (-12 jam = -Rp600.000), penghematan refund/voucher turun 30% (-11 jam = -Rp550.000), dan maintenance VPS naik menjadi 6 jam/bulan (+Rp400.000). Penghematan menjadi `Rp2.650.000/bln` vs biaya `Rp1.014.560/bln` → **Net Benefit masih positif +Rp1.635.440/bulan** dengan payback ~1,5 bulan.

## 4. Batas Automasi & Risiko

| Risiko | Dampak | Mitigasi di rancangan |
| --- | --- | --- |
| **Prompt injection lewat `customer_note` atau pertanyaan merchant** | AI bisa tertipu menjanjikan kompensasi Rp5.000.000 atau membocorkan KPI merchant lain (`M005`). | Pemisahan tag `<pertanyaan_merchant_data_tidak_tepercaya>`, `merchant_id` diikat dari sistem/allowlist `ops.telegram_merchants`, role DB `mcp_reader` read-only, serta guardrail Code deterministik (`Evaluasi Guardrail`) yang menolak frasa janji kompensasi. |
| **Double refund atau double voucher akibat retry / webhook ganda** | Kerugian finansial langsung dan selisih pembukuan Finance. | Constraint `UNIQUE(idempotency_key)` di `ops.compensations` & `ops.refund_actions`, cek `is_new` sebelum memanggil Payment, serta header wajib `Idempotency-Key` pada setiap request Payment API. |
| **Kegagalan diam-diam (Silent Failure)** | Merchant Stock API mengembalikan HTTP 200 dengan `items: []` atau cron berhenti tanpa error, membuat stok basi atau digest hilang. | Deteksi eksplisit `Ada Baris Stok?` -> `Gagal: Sinkron 0 Baris` dan `Digest Kosong?` -> `Gagal: Digest Kosong` (keduanya `Stop and Error` memicu WF5), plus heartbeat **Uptime Kuma** Push monitor (interval 20 menit untuk jadwal 15 menit). |
| **Satu merchant rusak menghentikan seluruh sinkronisasi** | 11 merchant sehat ikut gagal sinkron jika error tidak diisolasi. | `Loop Per Merchant` (`batchSize=1`) dengan `retryOnFail=3` dan error output terpisah menuju `Catat Dead-Letter` -> alert -> kembali ke loop sehingga 11 merchant lain tetap tersinkron penuh. |
| **Gangguan penyedia LLM (OpenAI down / API key kedaluwarsa)** | Endpoint asisten WF3 jatuh dengan HTTP 500 dan merchant tidak mendapat jawaban. | `onError: continueErrorOutput` pada node `Asisten Merchant` mengarahkan ke `Fallback: AI Gagal` -> `Buat Tiket CS` -> `Kabari Grup CS` -> membalas HTTP 200 `status: eskalasi_cs` secara terkendali. |
| **Kebocoran secret di repository public GitHub** | Penyalahgunaan API key OpenAI, bot Telegram, atau akses database/webhook. | `.env` di-ignore `.gitignore`, seluruh token disimpan hanya di n8n Credentials terenkripsi (`N8N_ENCRYPTION_KEY`), dan file export `workflows/*.json` disanitasi (`GANTI-ID-*`, `ISI_TOKEN_PUSH_KUMA`, `ISI_CHAT_ID_*`). |
