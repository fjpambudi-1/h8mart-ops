# Bot Telegram H8Mart Assistant

[Guide](README.md) · [Soal bagian 3](../README.md#3-sistem-yang-harus-dibangun)

Tiap peserta membuat **satu bot** lewat **@BotFather** (gratis) dan menyambungkannya ke n8n dengan credential **Telegram API**. Token dari BotFather **tidak pernah** masuk repo, `.env`, atau export; hanya ada di credential n8n. Langkah membuat bot, grup tim, dan mengambil `chat_id`: [SETUP.md bagian 5b](../SETUP.md#5b-bot-telegram-h8mart-assistant).

## Satu bot, tiga grup tim

Di perusahaan nyata, tiap tim punya ruang obrolannya sendiri. Bot kalian dimasukkan ke **tiga grup Telegram**, dan setiap pesan dikirim ke grup tim yang harus bertindak. Kalian sendiri anggota ketiga grup itu dan sekaligus berperan sebagai merchant lewat chat pribadi dengan bot.

| Chat | Siapa yang membaca | Pesan yang masuk | Workflow |
| --- | --- | --- | --- |
| Grup **H8Mart Tim Ops** | tim operasional | digest pagi 07.00, alert kegagalan, alert perlambatan, sinkron berhenti | WF1, WF5 |
| Grup **H8Mart Tim Finance** | tim finance | permintaan approval refund di atas ambang (tombol Approve/Decline) | WF4 |
| Grup **H8Mart Tim CS** | tim customer service | pertanyaan merchant yang dieskalasi asisten AI (nomor tiket, pertanyaan, alasan) | WF3 |
| Chat pribadi dengan bot | merchant (diperankan kalian) | tanya jawab dengan asisten AI (nilai penuh) | WF3 |

Satu bot cukup untuk semua grup: token tetap satu, yang berbeda hanya `chat_id` tujuan tiap node Telegram. `chat_id` grup berupa angka negatif (mis. `-4812345678`; grup besar berawalan `-100`).

## Lima jenis pesan bot

| # | Touchpoint | Tujuan | Node Telegram | Workflow | Bisa dikerjakan |
| --- | --- | --- | --- | --- | --- |
| 1 | **Digest pagi** (order, cancel rate, SLA; nilai penuh: alasan batal teratas dari MCP), format rapi | grup Ops | Send Message | WF1 | lokal, setelah WF1 (W2D2) |
| 2 | **Alert** Error Workflow (workflow, node, waktu, `order_id` atau `merchant_id`); alert kegagalan diam-diam dan durasi memakai jalur yang sama | grup Ops | Send Message | WF5 | lokal, sejak W1D5 |
| 3 | **Approval Finance** untuk refund di atas ambang: pesan dengan tombol Approve/Decline | grup Finance | Send and Wait for Response (Response Type `Approval`, Type of Approval `Approve and Disapprove`) | WF4 | **setelah VPS HTTPS hidup** (W2D4); selama lokal pakai [Wait node](#menguji-approval-selama-lokal-wait-node) |
| 4 | **Eskalasi ke CS**: tiket baru dari asisten AI | grup CS | Send Message | WF3 | lokal |
| 5 | **Chat asisten merchant** (nilai penuh): merchant bertanya lewat chat, WF3 menjawab | chat pribadi | Telegram Trigger (+ Send Message untuk balasan) | WF3 (Webhook WF3 tetap jalur utama) | setelah VPS HTTPS hidup; selama lokal, uji lewat Webhook (kontrak sama) |

Contoh dari VPS instruktur (n8n self-hosted HTTPS, Approve Within Chat aktif): sebelum dan sesudah tim Finance menekan **Approve**. Setelah diketuk, tombol hilang, pesan berubah menjadi "Approved by ...", dan refund dibayar sekali (`ops.refund_actions` = `refunded`).

| Menunggu keputusan (order `HM-SP-099`) | Setelah Approve (order `HM-SP-005`) |
| --- | --- |
| <img src="../assets/telegram/tg-finance-request.png" alt="Pesan approval dengan tombol Decline dan Approve" width="230"> | <img src="../assets/telegram/tg-finance.png" alt="Pesan approval berubah menjadi Approved by" width="230"> |

## Aturan

- **Mengirim pesan biasa tidak butuh HTTPS**, jadi digest dan alert bisa jalan dari laptop. **Tombol approval butuh instance HTTPS publik**: tombol Send and Wait berisi resume URL n8n, dan Telegram menolak URL `localhost` (node gagal dengan `Bad Request: inline keyboard button URL ... is invalid: Wrong HTTP URL`). **Telegram Trigger untuk chat asisten juga butuh webhook HTTPS publik** (instance setelah W2D4).
- **Approval satu ketukan (setelah HTTPS):** di node Send and Wait for Response, aktifkan **Approve Within Chat**. Tombol Approve/Decline lalu bekerja langsung di chat (tanpa membuka browser), dan pesan berubah menjadi "Approved by ..." atau "Declined by ..." dengan tombol hilang. Tanpa opsi ini tombol membuka halaman n8n di browser dan pesan di chat tidak berubah. Bila bot yang sama dipakai Telegram Trigger chat asisten, pakai node **Telegram Trigger versi terbaru** (node yang baru ditambahkan di n8n 2.44.7 otomatis versi terbaru): versi lama tidak meneruskan ketukan tombol ke node approval dan node approval gagal.
- **Satu bot hanya punya satu webhook:** Test URL dan Production URL saling menimpa. Pakai **bot kedua** untuk uji, atau unpublish workflow bila memakai Test URL.
- **Format pesan:** node Telegram memakai Markdown secara bawaan, jadi karakter `_` dan `*` di teks (mis. `order_id`) dapat membuat Telegram menolak pesan (`can't parse entities`). Tulis teks tanpa karakter itu atau, di Send Message, pilih Parse Mode `HTML`. **Send and Wait for Response selalu memakai Markdown** (tidak ada pilihan Parse Mode), jadi pesan approval harus bebas `_` dan `*`.
- **Grup dan Telegram Trigger:** di grup, bot hanya menerima perintah (`/...`) dan pesan yang menyebut bot. Bila chat asisten dikerjakan, pesan dari grup ikut sampai ke Telegram Trigger dan harus ditolak allowlist seperti chat asing.
- **Allowlist `chat_id` (wajib bila chat asisten dikerjakan):** isi `ops.telegram_merchants` (`chat_id`, `merchant_id`) dengan chat kalian sendiri, dipetakan ke satu merchant pilihan kalian (mis. `M003`); perintah pengisiannya ada di [SETUP.md bagian 5b](../SETUP.md#5b-bot-telegram-h8mart-assistant). `merchant_id` selalu diambil dari tabel itu, **bukan** dari teks pesan; chat yang tidak terdaftar dijawab sopan bahwa akunnya belum terdaftar dan **tidak** diteruskan ke agent.
- Mock Notification API tetap dipakai untuk notifikasi pelanggan dan merchant dan sebagai jejak yang bisa dicek penilai; digest dan alert boleh dikirim ke keduanya.

## Menguji approval selama lokal (Wait node)

Telegram menolak tombol ber-URL `localhost`, jadi selama lokal pakai **Wait node** (Resume `On Webhook Call`): kirim resume URL-nya (`{{ $execution.resumeUrl }}`) sebagai teks biasa lewat Send Message, lalu buka di browser laptop dengan keputusan di parameter query (mis. `?keputusan=approve`). Setelah HTTPS, tombol bisa dibuka dari HP, dan opsi **Approve Within Chat** memberi persetujuan satu ketukan di dalam chat.
