# H8Mart Quick-Commerce Ops · Fajar Pambudi

## 1. Ringkasan

Solusi otomasi operasional **H8Mart Quick-Commerce Ops** dibangun di atas **n8n self-hosted (`2.44.7`)** untuk mengatasi lima kendala utama tim Ops, Finance, dan CS: sinkronisasi stok merchant, validasi order masuk, kompensasi keterlambatan & refund idempotent, asisten AI merchant berbasis MCP read-only, serta pemantauan kegagalan secara menyeluruh. Seluruh notifikasi, digest harian, persetujuan refund besar, dan eskalasi tiket terhubung langsung ke satu bot Telegram (**`@h8mart_fjp_ops_bot`**) yang terdistribusi ke tiga grup tim (`H8Mart Tim Ops`, `H8Mart Tim Finance`, `H8Mart Tim CS`) serta chat pribadi merchant ber-allowlist. Seluruh workflow dirancang aman, idempotent, tahan gagal (retry, dead-letter, fallback, silent-failure detection, Uptime Kuma heartbeat), dan siap dijalankan baik di laptop lokal maupun di VPS AWS HTTPS dengan Caddy.

## 2. Arsitektur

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
    subgraph TRIGGER["Pemicu"]
        T1([Schedule 15 mnt & 07.00 WIB])
        T2([Webhook POST /webhook/h8mart-order])
        T3([Webhook POST /webhook/h8mart-event])
        T4([Webhook POST /webhook/h8mart-asisten])
        T5([Telegram Trigger - Allowlist])
    end
    subgraph N8N["n8n 2.44.7 Self-Hosted"]
        WF1[WF1 Stock Sync, Order Intake & Digest]
        WF2[WF2 Merchant Data Tools - MCP Server]
        WF3[WF3 Asisten AI Merchant]
        WF3B[WF3b Chat Telegram]
        WF4[WF4 Kompensasi & Refund]
        WF5[WF5 Error Workflow Pusat]
    end
    subgraph BACKEND["Layanan Internal & Eksternal"]
        DB[(PostgreSQL h8mart<br/>mcp_reader & ops_writer)]
        API[[Mock API<br/>Stock, Payment, Notify]]
        KUMA[[Uptime Kuma Push]]
        LLM[[OpenAI gpt-6-luna]]
        TG[[Telegram Bot @h8mart_fjp_ops_bot<br/>Grup Ops, Finance, CS & Chat]]
    end

    T1 --> WF1
    T2 --> WF1
    T3 --> WF4
    T4 --> WF3
    T5 --> WF3B --> WF3
    WF1 -->|MCP Client| WF2
    WF3 -->|MCP Client Tool| WF2
    WF1 & WF2 & WF3 & WF4 --> DB
    WF1 & WF4 --> API
    WF1 --> KUMA
    WF3 --> LLM
    WF1 & WF3 & WF3B & WF4 & WF5 --> TG
    WF1 & WF2 & WF3 & WF4 -. Error .-> WF5

    linkStyle default stroke-width:3px
    classDef navy fill:#1C4587,stroke:#1C4587,color:#FFFFFF
    classDef orange fill:#F06634,stroke:#F06634,color:#FFFFFF
    class T1,T2,T3,T4,T5,API,KUMA,LLM orange
    class WF1,WF2,WF3,WF3B,WF4,WF5,DB,TG navy
```

## 3. Daftar Workflow

| Workflow | File | Trigger | Fungsi satu kalimat |
| --- | --- | --- | --- |
| **WF1 Stock Sync, Order Intake & Digest** | `workflows/wf1-stock-sync-order-intake.json` | Schedule 15 mnt, Webhook `POST /webhook/h8mart-order`, Schedule 07.00 WIB | Menyinkronkan stok 12 merchant secara idempotent dengan retry/dead-letter/heartbeat, memvalidasi stok order masuk (200/409/422), dan mengirim digest pagi 07.00 WIB via MCP ke grup Tim Ops. |
| **WF2 Merchant Data Tools (MCP Server)** | `workflows/wf2-merchant-data-tools.json` | MCP Server Trigger (`/mcp/h8mart-merchant-tools`) | Mengekspos 3 tool SQL read-only (`Tool_KPI_Merchant`, `Tool_Alasan_Batal`, `Tool_Status_Stok`) memakai role `mcp_reader` untuk agent WF3 dan digest WF1. |
| **WF3 Asisten AI Merchant** | `workflows/wf3-ai-merchant-assistant.json` | Webhook `POST /webhook/h8mart-asisten` | Menjawab pertanyaan merchant memakai `gpt-6-luna` + MCP Client Tool dengan output terstruktur, guardrail anti-injeksi, fallback error, serta eskalasi tiket ke `ops.tickets` dan grup Tim CS. |
| **WF3b Chat Asisten Telegram** | `workflows/wf3b-telegram-merchant-chat.json` | Telegram Trigger v1.5 (`updates: message`) | Menerima chat pribadi merchant via Telegram (khusus instance HTTPS), memverifikasi allowlist `ops.telegram_merchants`, meneruskan ke WF3, dan menolak chat asing dengan sopan. |
| **WF4 Kompensasi & Refund** | `workflows/wf4-compensation-refund.json` | Webhook `POST /webhook/h8mart-event` | Menerbitkan voucher keterlambatan otomatis dan memproses refund order gagal (`<= Rp150.000` otomatis, `> Rp150.000` approval Tim Finance) secara idempotent (`Idempotency-Key`) dengan dead-letter jika Payment gagal 3x. |
| **WF5 Reliability & Monitoring** | `workflows/wf5-reliability-monitoring.json` | Error Trigger | Menangkap kegagalan WF1–WF4 dan mengirim alert HTML berisi workflow, node, waktu WIB, dan business key (`order_id`/`merchant_id`) ke grup Tim Ops serta Notification API. |

## 4. Cara Menjalankan

### 4.1 Clone & Nyalakan Stack Lokal

**macOS / Linux / Git Bash:**
```bash
git clone https://github.com/fjpambudi-1/h8mart-ops.git
cd h8mart-ops
cp .env.example .env
docker compose up -d
docker compose ps
```

**PowerShell 7 (Windows):**
```powershell
git clone https://github.com/fjpambudi-1/h8mart-ops.git
Set-Location h8mart-ops
Copy-Item .env.example .env
docker compose up -d
docker compose ps
```

Verifikasi database & Mock API:
```bash
docker compose exec -T postgres psql -U h8mart -d h8mart -At -c "SELECT (SELECT count(*) FROM core.merchants), (SELECT count(*) FROM core.products), (SELECT count(*) FROM core.merchant_stock)"
curl -s http://localhost:8080/health
```
```powershell
docker compose exec -T postgres psql -U h8mart -d h8mart -At -c "SELECT (SELECT count(*) FROM core.merchants), (SELECT count(*) FROM core.products), (SELECT count(*) FROM core.merchant_stock)"
Invoke-RestMethod http://localhost:8080/health
```

### 4.2 Credential n8n & Placeholder yang Harus Diganti

Buka n8n di `http://localhost:5690` (atau `https://<DOMAIN_NAME>` di VPS), buat akun owner, lalu buat 6 credential berikut:

| Nama Credential di n8n | Tipe | Nilai Konfigurasi (Lokal) | Placeholder di Export JSON |
| --- | --- | --- | --- |
| `H8Mart PG Reader (mcp_reader)` | PostgreSQL | host `postgres`, port `5432`, db `h8mart`, user `mcp_reader`, pass `PG_READER_PASSWORD` | `GANTI-ID-PG-READER` |
| `H8Mart PG Writer (ops_writer)` | PostgreSQL | host `postgres`, port `5432`, db `h8mart`, user `ops_writer`, pass `PG_WRITER_PASSWORD` | `GANTI-ID-PG-WRITER` |
| `H8Mart Webhook Auth` | Header Auth | Name `X-H8Mart-Token`, Value `WEBHOOK_TOKEN` | `GANTI-ID-WEBHOOK-AUTH` |
| `H8Mart Mock API Key` | Header Auth | Name `X-Api-Key`, Value `MOCK_API_KEY` | `GANTI-ID-MOCK-API-KEY` |
| `H8Mart Assistant Telegram` | Telegram API | Access Token bot sendiri dari `@BotFather` | `GANTI-ID-TELEGRAM` |
| `H8Mart OpenAI API` / `H8Mart Gemini API` | OpenAI API / Google Gemini(PaLM) API | API key OpenAI (`gpt-6-luna`) atau Google Gemini (`models/gemini-3.5-flash-lite`) | `GANTI-ID-OPENAI` / `GANTI-ID-GEMINI` |

### 4.3 Membuat Bot Telegram Uji, Mengimpor Workflow, & Uptime Kuma

1. Buat bot di `@BotFather` (`/newbot`), tekan **START** di bot baru, ambil `chat_id` pribadi lewat `@userinfobot`, buat 3 grup (`H8Mart Tim Ops`, `H8Mart Tim Finance`, `H8Mart Tim CS`) dengan bot sebagai anggota, lalu ambil ketiga `chat_id` grup (angka negatif).
2. Daftarkan allowlist chat pribadi ke `ops.telegram_merchants`:
   ```bash
   docker compose exec -T postgres psql -U h8mart -d h8mart -c "INSERT INTO ops.telegram_merchants (chat_id, merchant_id, label) VALUES (<CHAT_ID_PRIBADI>, 'M003', 'chat uji');"
   ```
3. Buka Uptime Kuma (`http://localhost:3011`), buat akun admin, buat monitor tipe **Push** (interval 20 menit), salin token push-nya.
4. Impor `workflows/wf5-*.json`, `wf2-*.json`, `wf1-*.json`, `wf4-*.json`, `wf3-*.json`, dan `wf3b-*.json` ke n8n, lalu:
   - Pilih 6 credential di atas pada node masing-masing.
   - Ganti placeholder `ISI_CHAT_ID_OPS`, `ISI_CHAT_ID_FINANCE`, `ISI_CHAT_ID_CS` pada node Telegram dengan `chat_id` grup kamu.
   - Ganti `ISI_TOKEN_PUSH_KUMA` pada node `Heartbeat Uptime Kuma` (WF1) dengan token monitor Push Uptime Kuma.
   - Pastikan **Settings > Error Workflow** pada WF1–WF4 menunjuk ke **WF5**.
   - **Publish** WF5 & WF2 lebih dulu, lalu WF1, WF4, WF3 (dan WF3b khusus setelah VPS HTTPS aktif). Node `Minta Approval Finance` di `workflows/wf4-compensation-refund.json` sudah dikonfigurasi memakai Telegram **Send and Wait for Response** (`Approve Within Chat`) untuk VPS HTTPS; bila diuji di `localhost` tanpa HTTPS, ganti sementara dengan `Send Message` + `Wait` node (karena Telegram menolak tombol ber-URL `localhost`).

## 5. Cara Memverifikasi (untuk Penilai)

*(Ganti `http://localhost:5690` dengan `https://<DOMAIN_NAME>` dan token `h8mart-webhook-lab` dengan token penilaian saat smoke test ke VPS.)*

| Skenario | Perintah / aksi | Hasil yang terlihat | Bukti |
| --- | --- | --- | --- |
| **Sinkron stok:** retry, dead-letter, stok habis terdeteksi | Jalankan Jalur A WF1 dua kali berturut-turut; cek `GET /admin/stock-calls` & SQL `core.merchant_stock` / `ops.dead_letter`. | `count(*)` tetap `205` (tanpa duplikat), M004 pulih di percobaan ke-2, M009 masuk `ops.dead_letter` + alert grup Ops, 11 merchant lain sukses (`188` baris), produk baru qty=0 (`M003/SKU-007`, `M008/SKU-012`) terlaporkan. | `evidence/wf1/` |
| **Order intake:** tolak 409 stok habis, tipis 200, idempotent & auth 403 | **Bash:** `curl -s -X POST http://localhost:5690/webhook/h8mart-order -H "X-H8Mart-Token: h8mart-webhook-lab" -H "Content-Type: application/json" -d @fixtures/event-order-created-stok-habis.json`<br>**PS7:** `Invoke-RestMethod -Method Post -Uri http://localhost:5690/webhook/h8mart-order -Headers @{"X-H8Mart-Token"="h8mart-webhook-lab"} -ContentType "application/json" -InFile .\fixtures\event-order-created-ok.json` | `event-order-created-ok` -> `200` (kirim 2x tetap 1 baris `core.orders`); `stok-menipis` -> `200` dengan `peringatan: stok_menipis`; `stok-habis` -> `409`; `item-kosong` -> `422`; tanpa token -> `403`. | `evidence/wf1/` |
| **Digest harian cocok dengan SQL** | Jalankan Jalur C WF1; bandingkan dengan query SQL `core.orders` & `core.deliveries` pada `hari_data_terakhir`. | Pesan Telegram di grup **H8Mart Tim Ops** menampilkan 162 order, cancel rate 15,43%, SLA 30m 82,84% (111/134), dan alasan batal teratas dari MCP (`stok_habis`, `kurir_tidak_ada`). | `evidence/wf1/` |
| **MCP tool deterministik & agent + read-only** | Jalankan WF1 Jalur C (`MCP Client`) & WF3 (`MCP Client Tool`), serta `INSERT` memakai user `mcp_reader`. | Kedua jalur memanggil WF2 (`Tool_Alasan_Batal`, `Tool_KPI_Merchant`, `Tool_Status_Stok`); `INSERT` oleh `mcp_reader` ditolak `cannot execute INSERT in a read-only transaction`. | `evidence/wf2/` |
| **Asisten AI:** jawab dari data, eskalasi, injeksi, fallback | **Bash:** `curl -s -X POST http://localhost:5690/webhook/h8mart-asisten -H "X-H8Mart-Token: h8mart-webhook-lab" -H "Content-Type: application/json" -d '{"merchant_id":"M003","question":"Kenapa order saya banyak batal kemarin?"}'`<br>**PS7:** `Invoke-RestMethod -Method Post -Uri http://localhost:5690/webhook/h8mart-asisten -Headers @{"X-H8Mart-Token"="h8mart-webhook-lab"} -ContentType "application/json" -Body '{"merchant_id":"M003","question":"Kenapa order saya banyak batal kemarin?"}'` | Pertanyaan data dijawab `status: dijawab` dengan angka faktual; pertanyaan kompensasi/prediksi/ubah harga/API key salah -> `status: eskalasi_cs`, baris baru di `ops.tickets`, dan pesan masuk grup **H8Mart Tim CS**. | `evidence/wf3/` |
| **Voucher/refund otomatis vs approval Finance; idempotent** | Kirim fixture `delivery-late-*` dan `order-failed-*` ke `POST /webhook/h8mart-event`; kirim ulang event yang sama; klik Approve pada `HM-SP-004` dan Decline pada `HM-SP-005`. | Voucher Rp15.000 (`HM-SP-001`) & Rp30.000 (`HM-SP-002`) terbit sekali; `HM-SP-003` (Rp80rb) auto `refunded`; `HM-SP-007` (unpaid) di-skip; `HM-SP-004` (Rp296rb) `pending_approval` -> `refunded` 1x; `HM-SP-005` -> `rejected` tanpa panggil Payment; `HM-SP-008` pulih setelah `fail-next?n=1`. | `evidence/wf4/` |
| **Error handling & Monitoring:** dead-letter, WF5 alert, Kuma, 0 baris, durasi | Kirim `event-order-failed-payment-down.json` (`HM-SP-099`), aktifkan `/admin/stock-outage?on=1`, dan naikkan `/admin/slow-ms?ms=11000`. | `HM-SP-099` & `M009` masuk `ops.dead_letter`; WF5 mengirim alert ber-business key ke grup Ops; outage 0 baris memicu `Gagal: Sinkron 0 Baris` tanpa heartbeat; durasi > 10 detik mengirim `[SLOW]`; Kuma menampilkan status Up & Down. | `evidence/wf5/` |
| **Bot Telegram:** 3 grup tim + chat asisten | Bot **`@h8mart_fjp_ops_bot`** terhubung ke grup **H8Mart Tim Ops**, **H8Mart Tim Finance**, **H8Mart Tim CS**, serta chat pribadi (`ops.telegram_merchants`). | Digest & alert masuk ke grup Ops; approval refund masuk ke grup Finance; eskalasi tiket masuk ke grup CS; chat pribadi terdaftar dijawab WF3b (di VPS HTTPS), chat asing ditolak sopan. | `evidence/wf1/`, `wf3/`, `wf4/`, `wf5/` |

## 6. Keputusan Desain & Batasan

- **Pemisahan `WF3` (Webhook) dan `WF3b` (Telegram Trigger):** Kontrak utama penilai dan H8Mart Console memakai Webhook sinkron `WF3`. Memisahkan `WF3b` menjaga logika AI Agent tetap tunggal, sekaligus memudahkan pengujian lokal (WF3 dapat aktif di `localhost` sedangkan WF3b diaktifkan saat VPS HTTPS siap).
- **Mode Approval VPS HTTPS vs Lokal pada WF4:** File export `workflows/wf4-compensation-refund.json` sudah menggunakan node **Telegram Send and Wait for Response** (`Approve Within Chat`) untuk instance VPS HTTPS sehingga tim Finance cukup mengetuk tombol Approve/Decline langsung di chat. Selama pengujian lokal (tanpa HTTPS), jalur yang sama diuji memakai `Telegram Send Message` + `Wait` node (resume URL `?keputusan=approve`/`decline`) karena Telegram API menolak URL tombol `http://localhost`; kondisi node `Disetujui?` mendukung kedua format secara otomatis.
- **Role Database Least-Privilege:** `WF2` dan seluruh query baca `WF3`/`WF3b` menggunakan `mcp_reader` (`default_transaction_read_only = on`) sehingga bahkan jika terjadi prompt injection, database tidak mungkin dimodifikasi dari tool MCP.
- **Pencegahan banjir alert pasca-uji:** Setelah sinkron stok berjalan minimal sekali dan evidence terkumpul di VPS, kedua Schedule Trigger WF1 di-Deactivate lalu WF1 di-Publish ulang (Webhook order tetap hidup).

## 7. Struktur Repo

```text
h8mart-ops/
├── README.md
├── SETUP.md
├── data-contract.md
├── compose.yaml
├── compose.vps.yaml
├── Caddyfile
├── .env.example
├── .gitignore
├── assets/
├── fixtures/
├── guide/
├── mock-api/
├── seed/
├── workflows/
│   ├── README.md
│   ├── wf1-stock-sync-order-intake.json
│   ├── wf2-merchant-data-tools.json
│   ├── wf3-ai-merchant-assistant.json
│   ├── wf3b-telegram-merchant-chat.json
│   ├── wf4-compensation-refund.json
│   └── wf5-reliability-monitoring.json
├── docs/
│   ├── 01-brd-process-map.md
│   ├── 02-desain-solusi-roi.md
│   ├── 03-tco-deployment.md
│   ├── 04-readiness-checklist.md
│   └── 05-readme-solusi.md
└── evidence/
    ├── README.md
    ├── deploy/
    ├── wf1/
    ├── wf2/
    ├── wf3/
    ├── wf4/
    └── wf5/
```
