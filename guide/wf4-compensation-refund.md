# WF4 · Kompensasi dan Refund

[Guide](README.md) · [Tugas](tasks.md) · cara membaca diagram: [Guide](README.md#cara-membaca-diagram)

## Syarat

### Minimum (Meet Expectations)

- Webhook menerima `delivery.late` dan `order.failed`.
- **Kebijakan rule-based yang kalian tetapkan dan dokumentasikan**, dengan ambang dan nominal ditulis eksplisit:
  - voucher keterlambatan **otomatis** sampai ambang tertentu;
  - refund di atas ambang **butuh approval tim Finance**. Pilih ambang refund otomatis sehingga fixture `event-order-failed-kecil.json` (Rp80.000) dibayar otomatis dan `event-order-failed-besar.json` (Rp296.000) menunggu approval; penilai memakai pola yang sama.
- **Approval lewat bot Telegram:** node **Send and Wait for Response** (Approval, tombol Approve dan Decline) mengirim pesan ke **grup H8Mart Tim Finance**.
  - Tombolnya baru bisa dipakai setelah VPS HTTPS hidup ([telegram-bot.md](telegram-bot.md)).
  - Selama lokal, uji jalur ini dengan **Wait node** (resume URL dibuka di browser laptop). Wait node dengan resume URL atau form tetap boleh sebagai alternatif bila tombol Telegram tidak dipakai.
- Keputusan tercatat di `ops.refund_actions`.
- Panggilan ke **Payment API dengan `Idempotency-Key`**, lalu **Notification API**, lalu catat di `ops.compensations` dan `ops.refund_actions`.
- Kegagalan Payment yang tidak pulih masuk dead-letter.

### Nilai penuh

- Voucher dan refund **hanya sekali** walau event atau approval terkirim dua kali.
- Finance bisa menolak (tercatat, Payment tidak dipanggil).
- Nominal refund = `core.orders.total_amount`.
- Retry Payment terbukti.

## Skenario

Nominal voucher dan ambang refund di bawah hanya contoh; pakai kebijakan yang kalian tetapkan sendiri di `docs/02-desain-solusi-roi.md`.

1. **Kurir telat 40 menit** (`event-delivery-late-berat.json`, order `HM-SP-002`): voucher dibuat sekali lewat Payment API dengan `Idempotency-Key`. Event yang sama dikirim lagi tidak membuat voucher kedua.

   ```bash
   docker compose exec -T postgres psql -U h8mart -d h8mart -c "SELECT order_id, kind, status, payment_ref FROM ops.compensations WHERE order_id = 'HM-SP-002'"
   ```

   ```text
    order_id  |  kind   | status | payment_ref
   -----------+---------+--------+-------------
    HM-SP-002 | voucher | issued | VC-00001
   ```

2. **Refund kecil** (`event-order-failed-kecil.json`, Rp80.000): di bawah ambang, langsung dibayar (`approved_by = auto`).
3. **Refund besar** (`event-order-failed-besar.json`, `HM-SP-004`, Rp296.000): usulan tercatat `pending_approval`, eksekusi **menunggu**, dan grup **H8Mart Tim Finance** menerima tombol Approve/Decline. Setelah Finance menekan Approve, Payment dipanggil tepat sekali (isi `approved_by` bebas kalian tentukan, asal menunjukkan siapa dan lewat apa keputusan diambil):

   ```bash
   docker compose exec -T postgres psql -U h8mart -d h8mart -c "SELECT order_id, amount, status, approved_by, payment_ref FROM ops.refund_actions WHERE order_id = 'HM-SP-004'"
   ```

   ```text
    order_id  | amount |  status  |   approved_by    | payment_ref
   -----------+--------+----------+------------------+-------------
    HM-SP-004 | 296000 | refunded | finance-telegram | RF-00002
   ```

| Approval di grup Finance (order `HM-SP-005` Rp224.000 di VPS, setelah Finance menekan Approve) | Console: tab Refund |
| --- | --- |
| <img src="../assets/telegram/tg-finance.png" alt="Tombol Approve dan Decline di grup H8Mart Tim Finance" width="230"> | <img src="../assets/console-refund.png" alt="Console tab Refund" width="460"> |

## Diagram

```mermaid
---
config:
  look: classic
  flowchart:
    subGraphTitleMargin:
      top: 12
      bottom: 12
---
flowchart TB
  subgraph EVENT["Event dan kebijakan"]
    direction LR
    W(["Terima Event"]) --> O["Ambil Order"]
    O --> K["Tentukan Kebijakan"]
    K --> T{"Jenis Event?<br/>Switch"}
  end
  subgraph VOUCHER["delivery.late: voucher otomatis"]
    direction LR
    V1["Catat Voucher"] --> V2["Panggil Payment Voucher"]
    V2 --> V3["Notifikasi Voucher"]
  end
  subgraph REFUND["order.failed: refund"]
    direction LR
    R1["Catat Usulan Refund"] --> R2{"Perlu Approval?"}
    R2 -->|ya| R3["Minta Approval Finance<br/>Send and Wait, grup Finance"]
    R3 --> R4{"Disetujui?"}
    R2 -->|tidak| R5["Panggil Payment Refund"]
    R4 -->|ya| R5
    R4 -.->|tidak| R6["Tandai Ditolak"]
    R5 --> R7["Catat Refund Selesai"]
    R7 --> R8["Notifikasi Refund"]
    R5 -. error .-> R9["Catat Dead-Letter"]
    R9 -.-> R10["Gagal: Payment"]
  end
  EVENT -->|delivery.late| VOUCHER
  EVENT -->|order.failed| REFUND
  VOUCHER ~~~ REFUND
  linkStyle default stroke-width:3px
  classDef navy fill:#1C4587,stroke:#1C4587,color:#FFFFFF
  classDef orange fill:#F06634,stroke:#F06634,color:#FFFFFF
  classDef opt fill:none,stroke:#F06634,stroke-width:3px,stroke-dasharray:6 4
  class W,O,K,T,R1,R2,R3,R4,R5,R7,R8,R9,R10 navy
  class V1,V2,V3 orange
  class R6 opt
  style EVENT fill:none,stroke:#1C4587,stroke-width:3px
  style VOUCHER fill:none,stroke:#F06634,stroke-width:3px
  style REFUND fill:none,stroke:#1C4587,stroke-width:3px
```

![Contoh canvas WF4](../assets/wf4-kompensasi.png)

