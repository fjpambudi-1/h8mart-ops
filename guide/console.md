# H8Mart Console

[Guide](README.md) · [SETUP](../SETUP.md#4b-buka-h8mart-console)

Console memberi wajah ke H8Mart: kalian melihat state bisnis berubah saat workflow n8n jalan, dan memicu event dari browser. Alat bantu uji mandiri, bukan bagian yang dinilai.

Buka `http://localhost:8080/console` (VPS lewat SSH tunnel: `http://localhost:18080/console`). Isi tab **Settings** dulu: path webhook workflow kalian dan nilai header token. Base URL n8n biarkan kosong (bawaan `http://n8n:5678`).

![Console: tab Order](../assets/console-order.png)

## Yang bisa dilihat (hanya baca, refresh otomatis 5 detik)

| Tab | Sumber | Berubah saat |
| --- | --- | --- |
| Order | `core.orders` | WF1 menerima `order.created` |
| Stok | `core.merchant_stock` + nama produk, filter merchant | sinkron stok WF1 |
| Kompensasi | `ops.compensations` | WF4 memproses `delivery.late` |
| Refund | `ops.refund_actions` | WF4 memproses `order.failed` (dan approval) |
| Dead-letter | `ops.dead_letter` | percobaan ulang habis atau error workflow |
| Tiket CS | `ops.tickets` | WF3 mengeskalasi pertanyaan |
| Sync | `ops.sync_runs` | tiap sinkron stok selesai |
| Mock API | memori mock-api | panggilan Payment (refund, voucher), Notification, Merchant Stock API |

Angka kecil di judul tab = jumlah baris di database. State **Mock API** hilang bila container `mock-api` restart.

## Yang bisa dipicu

- **Picu Event**: tombol **Kirim** per fixture (`order.created`, `delivery.late`, `order.failed`) dan **Lihat** untuk membuka isinya di kotak body (boleh diubah, mis. `order_id` baru) lalu **Kirim body ini**. Balasan n8n tampil lengkap: status HTTP, durasi, body.
- **Tanya Merchant**: pilih merchant, ketik pertanyaan (atau ambil dari dev set), kirim ke webhook asisten WF3. Jawaban, `status`, `confidence`, dan `data_dipakai` tampil di chat. `merchant_id` dikirim dari pilihan di console, bukan dari isi pertanyaan.

Fixture memakai `order_id` tetap, jadi kirim kedua kali tidak menambah baris (idempotent, memang itu yang diuji). Untuk order baru klik **order_id baru** di kotak body. `delivery.late` dan `order.failed` hanya berlaku untuk order yang sudah ada di tab **Order**: buat order dulu lewat `order.created`, lalu kirim event lanjutannya dengan `order_id` yang sama.

![Console: Picu Event dan balasan n8n](../assets/console-trigger.png)

![Console: Tanya Merchant](../assets/console-chat.png)

Mode webhook di Settings: **Production** (`/webhook/`, workflow Published) atau **Test** (`/webhook-test/`, tekan **Execute workflow** dulu).

## Contoh alur uji

| Workflow | Langkah di console | Yang harus terlihat |
| --- | --- | --- |
| WF1 order | Picu Event, kirim `event-order-created-ok` lalu `event-order-created-stok-habis` | balasan 200 lalu 409; tab **Order** bertambah satu baris untuk yang diterima |
| WF1 idempotensi | kirim `event-order-created-ok` dua kali | tab **Order** tetap satu baris untuk `order_id` itu |
| WF1 sinkron | jalankan sinkron di n8n | tab **Sync** bertambah, tab **Stok** terisi, tab **Mock API** menampilkan request per merchant |
| WF4 voucher | kirim `event-delivery-late-ringan` dan `...-berat` | tab **Kompensasi** dan **Mock API** (voucher) |
| WF4 refund | kirim `event-order-failed-kecil`, lalu `...-besar` | tab **Refund**: langsung `refunded`, dan `pending_approval` sampai Finance menyetujui |
| WF3 | Tanya Merchant, M003: `Kenapa order saya banyak batal kemarin?` | jawaban di chat; pertanyaan di luar data muncul di tab **Tiket CS** |
| WF5 | kirim `event-order-failed-payment-down` | tab **Dead-letter** dan **Mock API** (notifikasi alert) |

Kasus uji lengkap dan hasil yang diharapkan: [fixtures/README.md](../fixtures/README.md).

## Batasan

- Console tidak menulis ke database (role `mcp_reader`, hanya `SELECT`) dan tidak menampilkan secret.
- Token header hanya diteruskan ke n8n pada request itu; tidak disimpan atau dicatat server console.
- Console tidak menggantikan Executions di n8n: untuk melihat kenapa workflow gagal, buka Executions.
