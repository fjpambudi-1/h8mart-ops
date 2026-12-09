# 03 · TCO 12 Bulan + Keputusan Deployment · H8Mart Quick-Commerce Ops

**Nama:** Fajar Pambudi

*Tanggal referensi harga & kurs: **9 Desember 2026**.*
*Kurs acuan: **US\$1 = Rp16.000** | **€1 = US\$1,08 = Rp17.280**.*
*Sumber harga resmi:*
- *n8n Cloud: https://n8n.io/pricing (Pro Plan €50/bulan billed annually, kuota 10.000 eksekusi/bulan).*
- *AWS EC2 On-Demand Region Asia Pacific (Jakarta / `ap-southeast-3`): https://aws.amazon.com/ec2/pricing/on-demand/ (`t3.small` Linux US\$0,0264/jam; `c7i-flex.large` US\$0,0978/jam).*
- *AWS EBS `gp3` (`ap-southeast-3`): https://aws.amazon.com/ebs/pricing/ (US\$0,12/GB-bulan; snapshot S3/EBS ~US\$0,05/GB-bulan).*
- *AWS Public IPv4 Address: https://aws.amazon.com/vpc/pricing/ (US\$0,005/IP/jam).*
- *Domain & TLS: DuckDNS (https://www.duckdns.org, gratis) + Let's Encrypt via Caddy (gratis); atau domain `.id`/`.com` komersial (~US\$12/tahun).*

## 1. Opsi yang Dibandingkan

Estimasi volume eksekusi H8Mart: Sinkron stok (96/hari = 2.880/bln) + Digest (30/bln) + Order intake (4.180/bln) + Voucher & Refund (672/bln) + Asisten AI & MCP (~540/bln) ≈ **8.300 eksekusi/bulan** (membutuhkan minimal n8n Cloud **Pro Plan** 10.000 eksekusi/bulan karena Starter Plan 2.500 eksekusi tidak mencukupi).

| Opsi | Bentuk | Biaya awal | Biaya bulanan | Biaya 12 bulan | Catatan kepatuhan / data |
| --- | --- | --- | --- | --- | --- |
| **Cloud (n8n Cloud Pro)** | Managed SaaS oleh n8n (server EU/US) + tetap butuh host terpisah untuk DB/API lokal | Rp0 (langsung pakai) | €50/bln × Rp17.280 = **Rp864.000/bln** *(belum termasuk biaya VPS DB/API tambahan ~Rp350.000/bln → total **Rp1.214.000/bln**)* | `12 × Rp1.214.000` = **Rp14.568.000/tahun** *(n8n Cloud saja: Rp10.368.000/tahun)* | Data eksekusi & payload order/pelanggan keluar dari Indonesia (region cloud n8n di luar negeri), membatasi kendali penuh atas lokasi data & firewall internal; biaya melonjak tajam jika eksekusi melewati 10.000/bulan. |
| **Self-hosted (VPS AWS Jakarta + Docker Compose)** | EC2 `t3.small` (2 vCPU, 2 GiB RAM + 2 GiB swap) + EBS 20 GiB `gp3` + Public IPv4 + Caddy HTTPS + DuckDNS | Rp0 *(infra on-demand; untuk Milestone ditanggung AWS Free Plan credit)* | Infra: **US\$25,52/bln** (Rp408.320) + Admin 2 jam × Rp100.000 = **Rp200.000/bln** → Total **Rp608.320/bln** | `12 × Rp608.320` = **Rp7.299.840/tahun** *(Infra saja: US\$306,24 ≈ Rp4.899.840/tahun)* | Data tetap berada di **region Jakarta (`ap-southeast-3`)** dalam jaringan Docker privat; hanya port 80/443 (Caddy) yang terbuka ke internet, sementara PostgreSQL, Mock API, Uptime Kuma, dan endpoint MCP (`/mcp/*`) terisolasi di dalam stack. |
| **On-premise (Server fisik H8Mart)** | Server mini-rack / workstation dedicated (16 GiB RAM, SSD RAID-1, UPS) di kantor H8Mart | Hardware + UPS: **Rp18.000.000** | Listrik & internet bisnis dedicated (porsi server): Rp450.000 + Admin/patching 4 jam × Rp100.000 = Rp400.000 → Total **Rp850.000/bln** | `Rp18.000.000 + (12 × Rp850.000)` = **Rp28.200.000/tahun pertama** *(tahun ke-2+: Rp10.200.000/tahun)* | Kendali fisik 100% di kantor H8Mart, tetapi risiko downtime listrik/ISP lokal tinggi, butuh IP statis/tunnel untuk webhook publik & Telegram, serta CAPEX awal terlalu besar untuk skala 12 merchant. |

### Rincian Rumus Biaya Self-Hosted (VPS AWS Jakarta `t3.small`)

| Komponen | Rumus (730 jam/bulan, 9 Des 2026) | Biaya / Bulan (USD) | Biaya / Bulan (IDR) |
| --- | --- | ---: | ---: |
| EC2 `t3.small` On-Demand (`ap-southeast-3`) | `730 jam × US$0,0264` | US\$19,27 | Rp308.320 |
| Public IPv4 AWS | `730 jam × US$0,0050` | US\$3,65 | Rp58.400 |
| EBS Volume 20 GiB `gp3` | `20 GiB × US$0,12` | US\$2,40 | Rp38.400 |
| Backup Snapshot (rata-rata 4 GiB incremental) | `4 GiB × US$0,05` | US\$0,20 | Rp3.200 |
| Domain & Sertifikat TLS | DuckDNS + Let's Encrypt (Caddy) | US\$0,00 | Rp0 |
| **Subtotal Infrastruktur** | `19,27 + 3,65 + 2,40 + 0,20` | **US\$25,52** | **Rp408.320** |
| Waktu Administrasi & Patching | `2 jam/bulan × Rp100.000/jam` | — | Rp200.000 |
| **Total Self-Hosted / Bulan** | `Rp408.320 + Rp200.000` | — | **Rp608.320** |
| **Total 12 Bulan (TCO)** | `12 × Rp608.320` | — | **Rp7.299.840** |

*(Catatan periode penilaian Milestone ±9 hari / 216 jam di `t3.small`: EC2 US\$5,70 + IPv4 US\$1,08 + EBS pro-rata US\$0,72 ≈ **US\$7,50**, tertutup oleh AWS Free Plan credit. Jika ingin headroom RAM lebih lega 4 GiB, opsi upgrade `c7i-flex.large` berbiaya `730 × US$0,0978 = US$71,39/bln`.)*

## 2. Keputusan & Justifikasi

**Opsi terpilih: Self-hosted (VPS AWS Region Asia Pacific Jakarta + Docker Compose + Caddy HTTPS).**

1. **Alasan finansial & skalabilitas eksekusi:** TCO 12 bulan self-hosted (**Rp7,30 juta/tahun**) lebih hemat **~50%** dibanding n8n Cloud Pro + hosting DB (**Rp14,57 juta/tahun**) dan **~74%** lebih hemat dibanding On-premise tahun pertama (**Rp28,20 juta**). Selain itu, self-hosted tidak dibatasi kuota 10.000 eksekusi/bulan sehingga aman ketika volume order dan sinkronisasi H8Mart tumbuh.
2. **Alasan teknis & arsitektur jaringan privat:** Seluruh komponen (`n8n`, `task-runners`, `postgres`, `mock-api`, `postgrest`, `uptime-kuma`) berjalan dalam satu jaringan Docker privat (`127.0.0.1` & nama service internal). Endpoint internal MCP Server (`http://n8n:5678/mcp/h8mart-merchant-tools`) dapat diblokir total dari internet oleh `Caddyfile` (`respond 403`), sekaligus mendukung webhook HTTPS publik untuk Telegram Trigger dan tombol Approval Finance.
3. **Syarat kepatuhan regulasi:** Mengacu pada **UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP) Pasal 35**, Pengendali Data Pribadi wajib menyusun dan menerapkan langkah teknis operasional serta menentukan tingkat keamanan Data Pribadi sesuai sifat dan risikonya. Penempatan VPS di region **Jakarta (`ap-southeast-3`)** dengan TLS HTTPS (Caddy), enkripsi credential n8n (`N8N_ENCRYPTION_KEY`), pemisahan role database (`mcp_reader` vs `ops_writer`), pembatasan Security Group (port DB/Kuma/API tertutup ke internet), serta masking PII di alert Telegram memenuhi kewajiban keamanan teknis operasional tersebut.

## 3. Rencana Deployment (Final)

| Item | Nilai |
| --- | --- |
| **Penyedia & spesifikasi instance** | AWS EC2 `ap-southeast-3` (Jakarta), Ubuntu Server 24.04 LTS (x86_64), tipe `t3.small` (2 vCPU, 2 GiB RAM + 2 GiB `/swapfile`) atau `c7i-flex.large` (4 GiB RAM), storage 20 GiB `gp3`. Security Group: TCP `22` hanya `My IP`, TCP `80` & `443` dari `0.0.0.0/0`; port `5690`, `5440`, `8080`, `3011` **tidak dibuka**. |
| **`compose.yaml`: service yang dijalankan** | 7 service saat VPS (`compose.yaml` + `compose.vps.yaml`): `n8n` (`2.44.7`), `task-runners` (`2.44.7`), `postgres` (`16.15-alpine`), `mock-api` (`node:24-alpine`), `postgrest` (`v16.6`), `uptime-kuma` (`2.5.8`), dan `caddy` (`2.11.7-alpine`). |
| **Variabel penting di `.env` (tanpa nilai rahasia)** | `N8N_VERSION`, `N8N_RUNNERS_AUTH_TOKEN`, `N8N_ENCRYPTION_KEY`, `DOMAIN_NAME`, `SSL_EMAIL`, `PG_SUPERUSER_PASSWORD`, `PG_READER_PASSWORD`, `PG_WRITER_PASSWORD`, `MOCK_API_KEY`, `WEBHOOK_TOKEN`, `EXECUTIONS_DATA_PRUNE=true`, `EXECUTIONS_DATA_MAX_AGE=336`. |
| **Database n8n** | **SQLite bawaan** di volume persisten `n8n_data` (`/home/node/.n8n/database.sqlite`). PostgreSQL (`postgres`, volume `pg_data`) dikhususkan untuk data bisnis H8Mart (`core.*` dan `ops.*`). |
| **HTTPS (domain + reverse proxy + sertifikat)** | Subdomain DuckDNS (`<domain-vps>.duckdns.org`) + **Caddy 2.11.7** reverse proxy ke `n8n:5678` dengan sertifikat TLS otomatis Let's Encrypt; blokir `/mcp/*`, `/mcp-test/*`, dan `/mcp-server/*` dengan HTTP `403`. |
| **Production URL yang dipanggil penilai** | • WF1 Order Intake: `https://<domain-vps>/webhook/h8mart-order`<br>• WF3 Asisten AI: `https://<domain-vps>/webhook/h8mart-asisten`<br>• WF4 Kompensasi & Refund: `https://<domain-vps>/webhook/h8mart-event`<br>*(URL aktual & token penilaian dikirim pribadi lewat DM instruktur, tidak di-commit ke repo publik. Saat pengujian lokal: `http://localhost:5690/webhook/...`.)* |
| **Backup (apa, seberapa sering, uji restore)** | • **Yang di-backup:** (1) `pg_dump` database PostgreSQL `h8mart`, (2) volume `n8n_data` + export JSON workflow & `.env` terenkripsi, (3) volume `kuma_data`.<br>• **Frekuensi:** Backup harian otomatis pukul 02.00 WIB via cron ke snapshot EBS / penyimpanan terpisah (retensi 14 hari).<br>• **Uji restore:** Dilakukan minimal 1x/bulan pada instance staging sementara dengan memverifikasi `SELECT count(*) FROM core.orders` dan impor workflow JSON tanpa error. |

## 4. Bukti Verifikasi

| Bukti | File |
| --- | --- |
| Status container stack (`docker compose ps`) | `evidence/deploy/02-compose-ps.txt` *(akan dilengkapi screenshot HTTPS & curl eksternal setelah VPS aktif)* |
| Verifikasi endpoint webhook Production (`curl`) | `evidence/deploy/03-curl.txt` |
| Browser HTTPS valid (setelah deploy VPS AWS + DuckDNS) | `evidence/deploy/01-https.png` *(menunggu provisioning VPS AWS)* |
