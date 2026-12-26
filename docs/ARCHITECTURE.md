# Kiến trúc Hệ thống — Unopizza

## 1. Kiến trúc Tổng thể

```mermaid
flowchart LR
    FE["Frontend SPA (React 19 + Vite + Tailwind + shadcn/ui)"]
    API["Backend API (FastAPI + SQLModel + Alembic)"]
    PG["PostgreSQL 16 + pgvector (768d HNSW)"]
    VNP["VNPay Sandbox v2.1.0 / Mock Gateway"]
    TPL["3PL Adapters: AhaMove v3 (INSTANT) & GHN v2 (STANDARD)"]
    GEM["Gemini Embedding API (gemini-embedding-001)"]

    FE -->|"REST JSON + OpenAPI TS Client"| API
    API -->|"ACID Transactions + Cosine Search"| PG
    API -->|"HMAC-SHA512 Redirect + IPN"| VNP
    API -->|"Quote / Dispatch / Idempotent Webhooks"| TPL
    API -->|"768-dim L2-normalized Vectors"| GEM
```

---

## 2. Mô hình Dữ liệu Chuẩn hóa (ERD)

```mermaid
erDiagram
    users ||--o{ user_addresses : "has"
    users ||--o{ stores : "owns"
    users ||--o{ carts : "has 2"
    users ||--o{ orders : "places"

    stores ||--o{ products : "sells"
    stores ||--o{ vouchers : "issues"
    stores ||--o{ sub_orders : "fulfills"

    products ||--o{ modifier_groups : "defines"
    modifier_groups ||--o{ modifiers : "contains"

    carts ||--o{ cart_items : "holds"
    orders ||--|{ sub_orders : "splits into"
    sub_orders ||--|{ order_items : "contains"
    order_items ||--o{ order_item_modifiers : "snapshots"
    orders ||--o{ payment_logs : "audits"
    sub_orders ||--o| shipments : "dispatches via 3PL"
    shipments ||--o{ shipment_webhook_logs : "deduplicates"
    sub_orders ||--o| reviews : "receives"
```

---

## 3. Quy tắc Nghiệp vụ & Đối soát Dòng tiền

1. **Tiền tệ:** Toàn bộ giá trị VND lưu kiểu số nguyên (`BIGINT` / `int`), tránh sai số dấu phẩy động.
2. **Định giá Pizza Half-and-Half:**
   - `base_price = max(product_a.base_price, product_b.base_price)`
   - `unit_price = base_price + sum(selected_modifiers.price_delta)`
3. **Đối soát trên từng `sub_order`:**
   - `net_after_store_voucher = max(0, subtotal - store_discount)`
   - `platform_fee = round(net_after_store_voucher * commission_rate_snapshot)` *(tính sau voucher quán, trước voucher sàn)*
   - `merchant_payout = net_after_store_voucher - platform_fee`
   - `customer_paid = max(0, net_after_store_voucher - platform_discount_allocated) + shipping_fee`
   - Khi đơn `STANDARD` có nhiều `sub_orders` dùng chung voucher sàn: phân bổ `platform_discount_allocated` theo tỷ lệ `net_after_store_voucher` (pro-rata), dồn phần dư làm tròn vào `sub_order` cuối sao cho `sum(sub_orders.customer_paid) == order.grand_total` và `reconciliation_diff == 0`.

---

## 4. Máy Trạng thái Đơn hàng & Đồng bộ 3PL

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> PREPARING : "Merchant nhận đơn (INSTANT)"
    PENDING --> PACKING : "Merchant xác nhận (STANDARD)"
    PENDING --> CANCELLED : "Khách / Quán hủy (hoàn kho & voucher)"
    PREPARING --> DELIVERING : "Gọi AhaMove v3 -> tạo Shipment"
    PACKING --> DELIVERING : "Gọi GHN v2 -> tạo Shipment"
    PREPARING --> CANCELLED : "Quán hủy sự cố bếp"
    PACKING --> CANCELLED : "Quán hủy hết hàng"
    DELIVERING --> COMPLETED : "Webhook 3PL DELIVERED / Merchant xác nhận"
    COMPLETED --> [*]
    CANCELLED --> [*]
```

- **Chống Race Condition:** Khóa dòng theo thứ tự cố định (`Order → SubOrder → Shipment / Product / Voucher`) bằng `SELECT ... FOR UPDATE` kèm `populate_existing=True`.
- **Idempotency:** Cả VNPay IPN (`payment_logs`) và 3PL Webhook (`shipment_webhook_logs.idempotency_key`) đều chống xử lý lặp và ngăn lùi trạng thái khi đơn đã ở trạng thái cuối (`DELIVERED` / `CANCELLED`).

---

## 5. Tuân thủ Bảo mật & Pháp lý TMĐT Việt Nam

- **NĐ 13/2023/NĐ-CP (Bảo vệ dữ liệu cá nhân):** Ẩn SĐT (`090****99`), địa chỉ (`[REDACTED_ADDRESS]`) và tên khách hàng trong log ứng dụng và log webhook 3PL; hiển thị thông báo chia sẻ thông tin giao nhận với đối tác 3PL tại màn hình Checkout.
- **NĐ 52/2013 & NĐ 85/2021 (Quản lý sàn TMĐT):** Khuyến cáo quy chế hoạt động, cơ chế thu phí hoa hồng minh bạch và banner *Môi trường học thuật & Thanh toán Sandbox*.
