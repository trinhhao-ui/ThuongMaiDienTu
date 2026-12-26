# Operational Runbook — Unopizza

Hướng dẫn vận hành, giám sát và xử lý sự cố (Incident Response) cho nền tảng **Unopizza**.

---

## 1. Kiểm tra Sức khỏe Hệ thống & Truy vết Log

- **Health Check Endpoint:** `GET /api/v1/utils/health-check/`
  - Thực hiện truy vấn `SELECT 1` vào PostgreSQL. Trả về `200 OK` (`true`) khi API và DB đều khỏe mạnh; trả về `503 Service Unavailable` nếu mất kết nối DB.
- **Request Tracing (`X-Request-ID`):**
  - Mọi response đều gắn header `X-Request-ID` (tái sử dụng từ request của client/proxy hoặc tự sinh UUID).
  - Toàn bộ log hệ thống sử dụng `redact_pii_payload()` / `redact_shipping_snapshot()` che giấu tự động số điện thoại, họ tên, địa chỉ, tên/SĐT tài xế theo Nghị định 13/2023/NĐ-CP.

---

## 2. Xử lý Sự cố Thanh toán (VNPay & Unpaid TTL)

### Sự cố 2.1: Khách đã trừ tiền trên VNPay nhưng đơn hàng vẫn ở trạng thái `UNPAID`
1. Lấy `payment_txn_ref` từ khách hàng và kiểm tra bảng `payment_logs` (theo `order_id` hoặc `txn_ref`).
2. Kiểm tra kết nối webhook `GET /api/v1/payments/vnpay/ipn` từ VNPay (tường lửa, SSL, hoặc chữ ký `VNPAY_HASH_SECRET` không khớp).
3. Đối chiếu mã giao dịch trên Merchant Portal của VNPay; nếu giao dịch đã thành công (`00`) nhưng IPN bị rớt mạng, kích hoạt replay IPN từ VNPay hoặc chạy quy trình đối soát `QueryDR`.

### Sự cố 2.2: Đơn online `UNPAID` quá 15 phút bị giữ tồn kho / giữ lượt voucher
- Gọi endpoint quản trị (yêu cầu JWT `ADMIN`):
  ```bash
  POST /api/v1/admin/orders/expire-unpaid?ttl_minutes=15
  ```
- Hệ thống tự động khóa từng `SubOrder` còn `PENDING`, chuyển sang `CANCELLED`, hoàn tồn kho `STANDARD`, hoàn `used_count` voucher và đánh dấu `VoucherUsage.is_restored = true`.
- *Lưu ý:* Nếu VNPay IPN `00` đến **sau** khi đơn đã bị hủy quá hạn, hệ thống không làm sống lại đơn đã hủy mà tự động chuyển đơn sang `REFUND_REQUIRED` và ghi bản ghi vào bảng `refund_records` để xử lý hoàn tiền cho khách.

### Sự cố 2.3: Xử lý hàng đợi hoàn tiền (`refund_records`)
- Dùng trực tiếp tab **Hoàn tiền** trong Admin Portal hoặc API:
  - Danh sách chờ hoàn: `GET /api/v1/admin/refunds?status=PENDING`
  - Xác nhận đã hoàn tiền (kèm mã giao dịch ngân hàng/VNPay): `PATCH /api/v1/admin/refunds/{refund_id}` với `{"status": "COMPLETED", "resolution_note": "VNPAY-REF-..."}`.
- Hoặc truy vấn đối soát trực tiếp trên PostgreSQL:
  ```sql
  SELECT id, order_id, sub_order_id, amount, reason, status, resolved_at, resolution_note, created_at
  FROM refund_records
  WHERE status = 'PENDING'
  ORDER BY created_at ASC;
  ```

---

## 3. Xử lý Sự cố Giao hàng 3PL (AhaMove / GHN)

### Sự cố 3.1: Merchant bấm "Gọi AhaMove / Gọi GHN" nhưng gặp lỗi `502 Bad Gateway` hoặc `503`
1. Kiểm tra biến môi trường `AHAMOVE_TOKEN` / `GHN_TOKEN` / `GHN_SHOP_ID` (trong production, `ENABLE_MOCK_SHIPPING` bắt buộc là `false`).
2. Nhờ kiến trúc **2-Phase Dispatch**, DB transaction đã được đóng trước khi gọi 3PL nên không gây khóa bảng hay treo connection pool.
3. Nếu 3PL đã tạo vận đơn nhưng kết nối bị đứt trước pha 3 (orphaned shipment), tra cứu trên dashboard AhaMove/GHN theo mã `sub_order_id` (lưu trong `client_order_code` / `remarks`), sau đó hủy vận đơn dư trên cổng 3PL hoặc cập nhật lại bảng `shipments`.

### Sự cố 3.2: Webhook 3PL bị từ chối `403 Forbidden`
- Kiểm tra header `X-Webhook-Signature` (HMAC-SHA256 hex digest của raw request body dùng khóa `SHIPPING_WEBHOOK_SECRET`) hoặc header dự phòng `X-Webhook-Secret`.
- Trạng thái `delivery_fail` của GHN được ánh xạ sang `CarrierStatus.DELIVERY_FAILED` (không tự động hủy đơn hay hoàn kho sớm); chỉ khi 3PL gửi trạng thái cuối `CANCELLED` / `return` đơn mới hủy và hoàn kho.

---

## 4. Quy trình Rollback Migration Database (Alembic)

> **Cảnh báo:** Luôn chụp snapshot/backup PostgreSQL trước khi chạy `alembic downgrade` trên môi trường staging/production.

```bash
# 1. Backup DB trước khi can thiệp
pg_dump "$DATABASE_URL" > "backup_$(date +%Y%m%d_%H%M%S).sql"

# 2. Kiểm tra revision hiện tại
cd backend
uv run alembic current

# 3. Hạ cấp 1 bước (ví dụ quay lại 0008 từ 0009_production_hardening)
uv run alembic downgrade -1
```

---

## 5. Quy trình Xoay vòng Bí mật (Secret Rotation)

| Biến môi trường | Ảnh hưởng khi xoay vòng | Quy trình an toàn |
|---|---|---|
| `SECRET_KEY` | Toàn bộ JWT hiện hành mất hiệu lực (người dùng đăng nhập lại) | Tạo chuỗi ngẫu nhiên ≥ 32 byte (`openssl rand -hex 32`), cập nhật secret manager, restart backend. |
| `VNPAY_HASH_SECRET` | Chữ ký VNPay URL & IPN sẽ sai nếu lệch với cổng VNPay | Cập nhật đồng bộ trên VNPay Portal và biến môi trường trong khung giờ thấp điểm. |
| `SHIPPING_WEBHOOK_SECRET` | Webhook AhaMove/GHN sẽ trả `403` nếu lệch khóa | Cập nhật đồng bộ trên cấu hình Webhook 3PL và biến môi trường, kiểm tra log `shipment_webhook_logs`. |
| `GEMINI_API_KEY` | Nếu bỏ trống, hệ thống chuyển sang `offline-deterministic-v1` | Sau khi gắn key mới, chạy lại re-index embedding sản phẩm để `embedding_provider` đồng nhất `gemini-embedding-001`. |

*Lưu ý Fail-Closed:* Ở môi trường khác `development`, ứng dụng sẽ **từ chối khởi động** nếu phát hiện secret mặc định (`changethis`, `replace-with-strong-*`, `UNOPIZZA_SANDBOX_SECRET_KEY_123456`) hoặc bật `ENABLE_MOCK_PAYMENT=true` / `ENABLE_MOCK_SHIPPING=true`.
