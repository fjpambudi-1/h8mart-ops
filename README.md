# Milestone 3 · H8Mart Quick-Commerce Ops

Dikerjakan **individu**. Dinilai dengan **rubric penilaian** (7 bagian, total 100; poin di [bagian 6](#6-penilaian)). Nilai berasal dari isi repo dan smoke test ke Production URL; presentasi W3D4 tidak dinilai.

> **Mulai di sini**
>
> 1. Buat repo **public** di akun GitHub kalian dari isi folder `set_1` ([bagian 5](#5-yang-dikumpulkan)), kirim link-nya ke instruktur lewat DM, lalu ikuti [SETUP.md](SETUP.md) sampai stack hidup dan data terbaca.
> 2. Buat bot Telegram kalian dan tiga grup tim ([SETUP.md bagian 5b](SETUP.md#5b-bot-telegram-h8mart-assistant), bergambar), lalu kirim satu pesan uji. Buka juga [H8Mart Console](guide/console.md) untuk melihat isi database.
> 3. Baca [Satu hari di H8Mart](#satu-hari-di-h8mart) supaya tahu apa yang dibangun, lalu daftar tugas kalian di [guide/tasks.md](guide/tasks.md). Bangun **WF5 lebih awal** dan **WF2 sebelum WF3**. Langkah per tahap ada di **Peta Kerja** ([bagian 4](#4-jadwal-weekday-phase-3)).
> 4. Simpan hasil sejak hari pertama ke `workflows/`, `docs/`, dan `evidence/`, lalu commit rutin.

## 1. Skenario

**H8Mart** (dibaca "Hacktiv8 Mart", fiktif) adalah aplikasi quick-commerce: belanja kebutuhan harian dari minimarket dan toko mitra di Jabodetabek, diantar kurir mitra dalam ±30 menit. H8Mart **tidak punya gudang sendiri**; stok ada di merchant, jadi kebenaran stok bergantung pada sinkronisasi dari sistem merchant. Dua belas merchant di tiga zona (Jakarta Selatan, Tangerang, Bekasi) sudah terhubung.

Tim Ops kewalahan karena lima hal:

1. **Stok tidak sinkron.** Sinkronisasi dari Merchant Stock API sering terlambat atau gagal diam-diam, sehingga pelanggan memesan barang yang ternyata habis.
2. **SLA 30 menit terlewat.** Kompensasi voucher diberikan manual lewat spreadsheet.
3. **Refund order gagal** diproses manual oleh tim finance, kadang dua kali.
4. **Merchant bertanya ke CS** ("kenapa order saya banyak batal kemarin?") dan CS menarik data manual. H8Mart ingin **asisten AI merchant**.
5. **Tidak ada yang tahu kalau laporan harian atau sinkronisasi stok berhenti.**

Tugas kalian: membangun **lima workflow n8n** yang menutup masalah itu, men-deploy-nya di instance self-hosted, dan mendokumentasikannya seperti proposal ke bisnis. Sistem kalian berbicara lewat **bot Telegram H8Mart Assistant di HP kalian**. Semua bahan (database, API tiruan, event, dataset uji) sudah disediakan; kalian tidak perlu mengerjakan Milestone 1 atau 2.

### Satu hari di H8Mart

Supaya jelas apa yang kalian bangun, ini satu hari kerja H8Mart **setelah** kelima workflow jalan. Tiap baris adalah kejadian nyata di bisnis, siapa yang melihat hasilnya, dan workflow yang menanganinya. Semua angka diambil dari data seed (hari data terakhir: lihat [bagian Data](#data-dan-uji-mandiri)).

| Kapan | Kejadian | Yang terjadi otomatis | Siapa melihat, di mana | Workflow |
| --- | --- | --- | --- | --- |
| Tiap 15 menit | Stok 12 merchant berubah di sistem mereka | Stok diambil dari Merchant Stock API dan disimpan tanpa duplikat. Satu merchant gagal 3 kali: dicatat di dead-letter, merchant lain tetap jalan | Tim Ops: alert di grup **H8Mart Tim Ops** | WF1 jalur A, WF5 |
| 07.00 | Tim Ops mulai kerja | Digest: jumlah order kemarin, cancel rate, SLA 30 menit, alasan batal teratas | Tim Ops: pesan di grup **H8Mart Tim Ops** | WF1 jalur C |
| Siang | Pelanggan checkout di aplikasi | Event `order.created` masuk. Stok cukup: order diterima (200). Stok habis: ditolak (409), aplikasi menampilkan "stok habis" | Pelanggan (aplikasi); kalian: [H8Mart Console](guide/console.md) tab Order | WF1 jalur B |
| Siang | Kurir telat 40 menit | Event `delivery.late`: voucher sesuai kebijakan yang kalian tetapkan, dibuat sekali lewat Payment API, pelanggan dapat notifikasi | Pelanggan; kalian: Console tab Kompensasi | WF4 |
| Sore | Order gagal, pelanggan sudah bayar Rp296.000 | Event `order.failed`: nilainya di atas ambang refund otomatis yang kalian tetapkan, jadi minta persetujuan. Finance menekan **Approve**, refund dibayar tepat sekali | Tim Finance: tombol Approve/Decline di grup **H8Mart Tim Finance** | WF4 |
| Sore | Merchant M003 bertanya "Kenapa order saya banyak batal kemarin?" | Asisten AI memanggil tool MCP (data KPI dan alasan batal), lalu menjawab: 15 order, 9 batal/gagal, 8 karena stok habis | Merchant: chat pribadi dengan bot (atau Console tab Tanya Merchant) | WF3, WF2 |
| Sore | Merchant bertanya hal yang tidak ada di data | Asisten tidak menebak: tiket CS dibuat dan grup CS dikabari | Tim CS: pesan di grup **H8Mart Tim CS** | WF3 |
| Kapan saja | Workflow gagal, sinkron berhenti, atau melambat | Alert berisi workflow, node, waktu, dan `order_id`/`merchant_id`; Uptime Kuma Down bila heartbeat berhenti | Tim Ops: grup **H8Mart Tim Ops**, Uptime Kuma | WF5 |

Seperti ini tampilannya di HP: workflow contoh instruktur berjalan di VPS HTTPS (n8n self-hosted di AWS), bot `H8Mart Assistant` milik instruktur.

| Grup Tim Ops: digest dan alert | Grup Tim Finance: approval refund | Grup Tim CS: eskalasi | Chat merchant dengan asisten |
| --- | --- | --- | --- |
| <img src="assets/telegram/tg-ops.png" alt="Digest dan alert di grup H8Mart Tim Ops" width="200"> | <img src="assets/telegram/tg-finance.png" alt="Approval refund di grup H8Mart Tim Finance" width="200"> | <img src="assets/telegram/tg-cs.png" alt="Eskalasi di grup H8Mart Tim CS" width="200"> | <img src="assets/telegram/tg-merchant.png" alt="Merchant bertanya ke asisten AI" width="200"> |

Isi database dan hasil tiap event bisa kalian lihat di **H8Mart Console** (`http://localhost:8080/console`, [guide/console.md](guide/console.md)). Contoh langkah demi langkah per workflow (event yang dikirim, balasan, baris database, pesan Telegram) ada di bagian **Skenario** tiap file [guide/](guide/README.md).

### Hasil akhir yang harus bisa ditunjukkan

1. **Order masuk** lewat Production URL: diterima bila stok cukup, ditolak (409) bila stok habis (WF1).
2. **Stok tersinkron** tiap 15 menit tanpa duplikat; merchant yang gagal permanen masuk dead-letter, merchant lain tetap jalan (WF1).
3. **Digest pagi 07.00** masuk ke bot Telegram kalian (WF1).
4. **Merchant bertanya**, asisten AI menjawab dari data lewat tool MCP, atau membuat tiket dan mengabari grup CS bila ragu (WF3 + WF2).
5. **Pengantaran telat** dapat voucher otomatis; **refund besar** menunggu approval tim Finance (tombol Telegram di grup Finance, atau Wait node selama lokal) dan dibayar tepat sekali (WF4).
6. **Kegagalan terlihat:** alert Telegram dengan business key, kegagalan diam-diam dan perlambatan terdeteksi, heartbeat Uptime Kuma Up dan Down (WF5).
7. **Semua berjalan di VPS HTTPS** dan terdokumentasi dalam lima dokumen seperti proposal ke bisnis.

## 2. Hasil Belajar

Setelah menyelesaikan Milestone, kalian dapat:

1. Memetakan proses manual (as-is) menjadi alur automasi (to-be) dengan titik manusia dan titik AI, memilih pendekatan rule-based, AI, atau manusia untuk tiap keputusan, dan memperkirakan ROI-nya.
2. Membangun workflow n8n end-to-end dengan trigger waktu (Schedule) dan event (Webhook), menggabungkan data dari beberapa sumber (Merge), serta memakai If/Switch dan Code node.
3. Mengintegrasikan API, webhook, dan database eksternal secara idempotent dengan credential yang aman.
4. Mengekspos tool read-only lewat MCP Server, memakainya dari MCP Client dan agent, serta menambahkan reasoning AI dengan output terstruktur, guardrail, dan fallback.
5. Menerapkan retry, dead-letter, alerting, dan Error Workflow dengan bukti eksekusi, serta memantau kegagalan diam-diam dan perlambatan.
6. Men-deploy n8n self-hosted dengan HTTPS, membandingkan biaya (TCO), dan menilai kesiapan governance sebelum production.

## 3. Sistem yang Harus Dibangun

### Peta arsitektur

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
  subgraph PEMICU["Pemicu"]
    P1(["Schedule 15 menit<br/>dan 07.00 WIB"])
    P2(["Webhook order.created"])
    P3(["Webhook delivery.late<br/>dan order.failed"])
    P4(["Pertanyaan merchant<br/>Webhook atau Telegram"])
  end
  subgraph N8N["n8n self-hosted"]
    WF1["WF1 Stock Sync,<br/>Order Intake, Digest"]
    WF4["WF4 Kompensasi<br/>dan Refund"]
    WF3["WF3 Asisten AI<br/>Merchant"]
    WF2["WF2 Merchant Data Tools<br/>MCP Server, read-only"]
    WF5["WF5 Error Workflow<br/>dan Monitoring"]
  end
  subgraph SISTEM["Sistem dan layanan"]
    DB[("PostgreSQL h8mart<br/>core dan ops")]
    API[["Mock API: Merchant Stock,<br/>Payment, Notification"]]
    KUMA[["Uptime Kuma"]]
    LLM[["OpenAI gpt-6-luna"]]
  end
  subgraph HP["HP kalian"]
    TG[["Bot Telegram<br/>H8Mart Assistant"]]
  end
  P1 --> WF1
  P2 --> WF1
  P3 --> WF4
  P4 --> WF3
  WF3 -->|MCP Client Tool| WF2
  WF1 -.->|MCP Client| WF2
  WF1 -. error .-> WF5
  WF2 & WF3 & WF4 -.-> WF5
  N8N ==>|nama service| SISTEM
  WF1 -->|digest| TG
  WF4 <-->|approval| TG
  WF5 -->|alert| TG
  linkStyle default stroke-width:3px
  classDef navy fill:#1C4587,stroke:#1C4587,color:#FFFFFF
  classDef orange fill:#F06634,stroke:#F06634,color:#FFFFFF
  class P1,P2,P3,P4,DB,API,KUMA,LLM orange
  class WF1,WF2,WF3,WF4,WF5,TG navy
  style PEMICU fill:none,stroke:#F06634,stroke-width:3px
  style N8N fill:none,stroke:#1C4587,stroke-width:3px
  style SISTEM fill:none,stroke:#F06634,stroke-width:3px
  style HP fill:none,stroke:#1C4587,stroke-width:3px
```

Diagram menunjukkan **susunan**, bukan konfigurasi. Syarat rinci tiap workflow ada di [guide/](guide/README.md).

### Struktur folder

Isi folder `set_1` menjadi isi repo kalian. Yang kalian isi hanya **tiga folder** (`workflows/`, `docs/`, `evidence/`); sisanya disediakan dan tidak diubah (kecuali `.env` lokal yang tidak di-commit). `.gitkeep` boleh dihapus setelah folder terisi.

```text
h8mart-ops/
│   # disediakan, tidak diubah
├── README.md          soal ini
├── SETUP.md           menjalankan stack di laptop dan VPS, membuat bot Telegram
├── data-contract.md   skema database, payload event, kontrak API
├── guide/             tugas per bagian penilaian, syarat tiap workflow, Telegram, pengumpulan
├── compose.yaml       stack lokal: n8n 2.44.7 + task runners, PostgreSQL, mock API, Uptime Kuma
├── compose.vps.yaml   tambahan untuk VPS (Caddy HTTPS), dipakai bersama compose.yaml
├── Caddyfile
├── .env.example       salin menjadi .env (tidak di-commit)
├── seed/              data sintetis 90 hari (12 merchant), role mcp_reader dan ops_writer
├── mock-api/          Merchant Stock, Payment, dan Notification API tiruan
├── fixtures/          event contoh dan dev set 10 kasus untuk asisten AI
├── assets/            gambar contoh canvas
│
│   # kalian isi
├── workflows/         export JSON WF1-WF5
├── docs/              lima dokumen kerangka (01-05), lengkapi
└── evidence/          bukti uji per workflow dan bukti deploy
    ├── wf1/ … wf5/
    └── deploy/
```

| Folder | Yang kalian isi | Mulai |
| --- | --- | --- |
| `workflows/` | Export JSON terbaru, nama `wf1-<nama>.json` … `wf5-<nama>.json`; credential ID dan token push Kuma diganti placeholder ([petunjuk](workflows/README.md)) | W1D5 |
| `docs/` | Lengkapi lima dokumen kerangka (nama file tetap) | Desain + ROI sejak S01; TCO dari S08; readiness dari S12; BRD + process map sejak awal (dirapikan di S13); README solusi setelah workflow selesai |
| `evidence/` | Bukti bernomor per workflow ([petunjuk](evidence/README.md)) | saat workflow itu jalan; `deploy/` setelah VPS hidup |

### Bot Telegram

Tiap peserta membuat **satu bot** lewat @BotFather (gratis) dan memasukkannya ke **tiga grup tim**: **H8Mart Tim Ops** (digest pagi dan alert), **H8Mart Tim Finance** (approval refund besar), dan **H8Mart Tim CS** (eskalasi dari asisten AI). Kalian berperan sebagai merchant lewat chat pribadi dengan bot (chat asisten, nilai penuh). Langkahnya di [SETUP.md bagian 5b](SETUP.md#5b-bot-telegram-h8mart-assistant). Token bot tidak pernah masuk repo, `.env`, atau export. Tombol approval dan chat asisten butuh VPS HTTPS; aturan lengkapnya di [guide/telegram-bot.md](guide/telegram-bot.md).

### Data dan uji mandiri

- Skema, payload event, dan kontrak API: [data-contract.md](data-contract.md).
- **Hari data terakhir:** semua "kemarin" dan "hari ini" di soal, digest, tool MCP, dan pertanyaan merchant merujuk ke tanggal di `core.data_info` (`SELECT hari_data_terakhir FROM core.data_info`), bukan jam sistem, jadi angkanya sama di setiap laptop dan VPS. Order live dari webhook tetap memakai tanggal sebenarnya. Rincian: [data-contract.md](data-contract.md) bagian 2.
- **Uji mandiri:** kirim event dari `fixtures/` ke webhook kalian. [fixtures/README.md](fixtures/README.md) memuat 28 Kasus Uji Publik dengan hasil yang diharapkan; tidak wajib dikumpulkan. Angka target ambil dari database dan hasil eksekusi sendiri.
- **Kasus tersembunyi:** penilai juga menjalankan kasus yang tidak ada di fixtures lewat Production URL, jadi jangan menyesuaikan workflow hanya agar lolos fixture. Bila API atau model tidak tersedia, workflow harus gagal secara terkendali (alert atau eskalasi) dan tidak mengembalikan hasil rekaan.
- Macet? Lihat [guide/common-mistakes.md](guide/common-mistakes.md).
- **Eksplorasi opsional (tidak dinilai, tanpa poin):** WhatsApp (butuh akun WhatsApp Business dan verifikasi Meta, tidak disediakan di kelas) dan ElevenLabs (voice note di WF3 lewat HTTP Request; node komunitas belum terbukti di n8n 2.44.7). Kontrak jawaban teks WF3 tetap sama.

## 4. Jadwal (Week/Day Phase 3)

Brief dirilis di **W1D5**, saat materi baru sampai Sesi 5, dan batas pengumpulan **W3D3 23.59**. Waktunya padat, jadi kerjakan tiap workflow **segera setelah sesi pendukungnya**, mulai dari **Minimum**; tambahkan **Nilai penuh** bila ada waktu. Tiap tahap diumumkan di #p3-milestone.

### Peta Kerja

**1. Kick-off · W1D5, mulai setelah brief**

- [ ] Langkah **Mulai di sini** selesai (repo public, `SETUP.md`, bot Telegram + tiga grup tim)
- [ ] Baca [Satu hari di H8Mart](#satu-hari-di-h8mart) dan bagian **Skenario** di tiap file guide
- [ ] [WF5](guide/wf5-reliability-monitoring.md): Error Workflow, alert ke grup Tim Ops, dead-letter (pola lab S05 hari ini)

Sesi pendukung: S01-S05 (W1D1-W1D5).

**2. Foundation · target W2D2**

- [ ] [WF1](guide/wf1-stock-sync-order-intake.md) jalur B: webhook order dengan Header Auth, cek stok, If/Switch, Respond to Webhook (200/409)
- [ ] WF1 jalur A: Schedule 15 menit, Retry On Fail, Merge katalog, upsert idempotent; jalur C: digest 07.00 ke grup Tim Ops
- [ ] [WF4](guide/wf4-compensation-refund.md): voucher otomatis dan refund otomatis di bawah ambang; Payment API dengan header `Idempotency-Key` sejak panggilan pertama ([data-contract.md](data-contract.md) bagian 4)
- [ ] [WF2](guide/wf2-merchant-data-tools.md): tiga tool read-only. Konsep MCP di S04; parameter tool `$fromAI` dipelajari dari docs [MCP Server Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-langchain.mcptrigger/), [node Postgres sebagai tool](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.postgres/), dan [`$fromAI()`](https://docs.n8n.io/build/integrate-ai/ai-examples/use-ai-for-parameters)

Sesi pendukung: S06 Scheduling (W2D1), S07 Integrated System (W2D2). Telegram: [node Telegram](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.telegram/) dan [Telegram Trigger](https://docs.n8n.io/integrations/builtin/trigger-nodes/n8n-nodes-base.telegramtrigger/).

**3. Deploy · target W2D5**

- [ ] **Satu VPS baru khusus Milestone** (instance lab S09 sudah di-terminate), dibuat setelah lab S09 (W2D4) dengan `SETUP.md` bagian 7, dan dibiarkan hidup sampai instruktur memberi tahu penilaian selesai
- [ ] Heartbeat Uptime Kuma; satu deteksi kegagalan diam-diam; satu alert ambang durasi (setelah S10, W2D5)
- [ ] `docs/03-tco-deployment.md` dari lab S08

Sesi pendukung: S08 Deployment & Cost (W2D3), S09 Self-Hosted (W2D4), S10 Monitoring (W2D5).

**4. AI & Approval · mulai W3D1, selesai W3D2**

- [ ] [WF3](guide/wf3-ai-merchant-assistant.md): agent, output terstruktur, guardrail, fallback, eskalasi ke grup Tim CS, lewat Webhook production
- [ ] WF4: approval Finance lewat tombol Telegram di VPS HTTPS (atau Wait node selama lokal); pelajari dari docs [Send and Wait for Response](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.telegram/message-operations/#send-and-wait-for-response) dan [Wait](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.wait/)

Sesi pendukung: S11 AI on Automation (W3D1), S12 Troubleshooting + Governance (W3D2).

**5. Submission · maksimal W3D3 23.59**

- [ ] Kelima workflow Published di VPS, evidence `wf1` sampai `wf5` dan `deploy` bernomor
- [ ] Lima dokumen final: BRD + process map (isi sejak awal dari skenario; dirapikan dengan S13 di W3D3), desain + ROI (S01), TCO tiga opsi berumus dengan tanggal dan sumber harga (S08), readiness checklist (S12), README solusi
- [ ] Push terakhir ke `main` dan DM info akses penilai sebelum 23.59

**6. Presentasi · W3D4**

Kalian mendemokan workflow yang berjalan (mis. dari bot Telegram di HP) dan menjelaskan alurnya. Presentasi **tidak dinilai**; nilai tetap dari rubric 7 bagian di [bagian 6](#6-penilaian). Durasi dan urutan diumumkan instruktur. Setelah W3D3, waktu kelas dipakai untuk presentasi Milestone (W3D4) dan Capstone Project (mulai W3D5).

## 5. Yang Dikumpulkan

Pengumpulan = **repo GitHub public di akun kalian sendiri**, satu repo per peserta; tanpa Pull Request. Repo public bisa dibaca siapa saja, jadi **jangan commit secret**; token penilaian hanya dikirim lewat DM.

1. **Buat repo public kosong** (mis. `h8mart-ops`) di akun GitHub kalian (tanpa README, `.gitignore`, atau lisensi), salin **isi** folder `set_1` hasil clone repo materi ke dalamnya (termasuk file tersembunyi seperti `.gitignore`), lalu push ke `main`. Kerja langsung di `main`; commit dan push rutin.
2. **Kirim link repo ke instruktur lewat DM** (`Milestone P3 · <Nama> · <link repo>`) begitu repo dibuat.
3. **Begitu selesai, kirim DM info akses penilai** (URL VPS, path webhook, token penilaian; bukan di repo atau channel). Milestone **dinilai begitu selesai**. Setelah DM terkirim, jangan push lagi kecuali instruktur memintanya.
4. **Maksimal W3D3 23.59 WIB:** yang dinilai adalah isi repo pada push terakhir ke `main`, dihitung dari **waktu push yang tercatat di GitHub** (bukan timestamp commit lokal).

README solusi (`docs/05-readme-solusi.md`) harus cukup bagi penilai untuk menjalankan dan memverifikasi tanpa bertanya. Rincian lain ada di [guide/submission.md](guide/submission.md): bukti (Evidence) per folder, cegah banjir alert dan digest, hal yang tidak boleh dikumpulkan, checklist sebelum push terakhir, dan format DM.

## 6. Penilaian

Rubric penilaian: 7 bagian, total 100. Tugas lengkap per bagian ada di [guide/tasks.md](guide/tasks.md), bukti yang diminta di [guide/submission.md](guide/submission.md#evidence).

| Bagian | Poin | Yang dilihat |
| --- | ---: | --- |
| [Business Requirement & Solution Design](guide/tasks.md#business-requirement--solution-design) | 15 | BRD dan process map as-is/to-be, keputusan rule-based vs AI vs manusia, estimasi ROI |
| [n8n Workflow Build](guide/tasks.md#n8n-workflow-build) | 20 | Trigger dan node yang tepat, data digabung dan diproses (Merge, If/Switch, Code), jadwal dan event |
| [System Integration & MCP](guide/tasks.md#system-integration--mcp) | 15 | Koneksi ke API, webhook, database, dan Telegram; MCP server dan agent tools |
| [AI on Automation](guide/tasks.md#ai-on-automation) | 10 | Asisten WF3: output di-parse, fallback, guardrail eskalasi |
| [Reliability & Monitoring](guide/tasks.md#reliability--monitoring) | 15 | Retry, dead-letter, alert, Error Workflow; heartbeat Kuma, deteksi gagal diam-diam, alert perlambatan |
| [Deployment, Cost & Governance](guide/tasks.md#deployment-cost--governance) | 15 | n8n berjalan di VPS dengan HTTPS, perbandingan biaya, credential dan akses aman, readiness checklist |
| [Workflow Quality & Documentation](guide/tasks.md#workflow-quality--documentation) | 10 | Berjalan end-to-end, nama node jelas, sticky note, README solusi |

Secret asli di repo, export, atau screenshot dan instance yang tidak berjalan saat dinilai sama-sama menurunkan nilai bagian Deployment, Cost & Governance.

Kumpulkan versi yang berjalan sebelum menyempurnakan. Bagian paling berisiko: **Deployment**. Bila instance kalian bermasalah, buat ulang dengan `SETUP.md` bagian Deploy ke VPS; menjalankan lokal dengan bukti (Plan B) tetap diterima, tetapi nilai Deployment berkurang.
