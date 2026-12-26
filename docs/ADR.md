# Architectural Decision Records (ADR) — Unopizza

Tài liệu này ghi nhận các quyết định kiến trúc trọng yếu của nền tảng **Unopizza (Hybrid O2O & E-Commerce Pizza Marketplace)**, các phương án bị loại bỏ, ranh giới **Non-goals**, và kế hoạch mở rộng khi lưu lượng tăng **10×**.

---

## ADR-001: Mô hình Dual Cart (`INSTANT` vs `STANDARD`) & Sub-Order Splitting

- **Bối cảnh:** Unopizza vận hành hai mô hình chuỗi cung ứng có ràng buộc SLA trái ngược nhau:
  - `INSTANT` (Pizza tươi nướng củi): giao hỏa tốc 20–35 phút qua **AhaMove**, nhiệt độ bánh giảm nhanh nếu gộp nhiều quán.
  - `STANDARD` (Nguyên liệu, phô mai, xốt, DIY Kit): giao liên quận 1–3 ngày qua **GHN**, người dùng có nhu cầu gộp nhiều gian hàng trong 1 phiên thanh toán để áp mã giảm giá toàn sàn.
- **Quyết định:**
  - Tách 2 giỏ hàng độc lập (`CartType.INSTANT` và `CartType.STANDARD`) trên cùng bảng `carts` với `UNIQUE(user_id, cart_type)`.
  - `INSTANT` cưỡng chế 1 quán / 1 giỏ (`replace_cart=true` khi đổi quán); `STANDARD` cho phép đa gian hàng và tự động tách `Order` (cha) thành `N` `SubOrder` (con) theo `store_id` kèm phân bổ `platform_discount_allocated` theo tỷ trọng giá trị sau voucher quán.
- **Phương án bị loại bỏ:**
  - *Single Cart trộn chung:* Bắt buộc tách thanh toán hoặc ghép shipper hỗn hợp, gây sai lệch phí 3PL và làm nguội bánh nóng.
  - *Hai ứng dụng/DB tách biệt:* Nhân đôi auth, sổ địa chỉ, voucher sàn và mất khả năng cross-sell nguyên liệu ngay trong modal cấu hình bánh.
- **Hệ quả:** Đơn giản hóa trải nghiệm người mua, nhưng `checkout_service` phải tính đối soát chính xác tới từng đồng VND (`Decimal ROUND_HALF_UP`, `reconciliation_diff == 0`) cho từng `SubOrder`, bao gồm cả trợ giá vận chuyển từ quán (`store_shipping_subsidy`) và sàn (`platform_shipping_subsidy`).

---

## ADR-002: ACID Concurrency Control (`SELECT ... FOR UPDATE`) & 2-Phase 3PL Dispatch

- **Bối cảnh:** Trong môi trường TMĐT thực tế, các lỗi nghiêm trọng nhất là: (1) double-submit tạo 2 đơn hàng cùng 1 giỏ, (2) race condition bán âm tồn kho (`stock_quantity < 0`) hoặc vượt lượt voucher (`used_count > usage_limit`), (3) giữ DB row lock trong lúc gọi HTTP API của đối tác 3PL làm cạn connection pool PostgreSQL.
- **Quyết định:**
  - **Checkout nguyên tử:** Khóa hàng `Cart` (`SELECT ... FOR UPDATE`) trước khi đọc `CartItem`, sau đó khóa `Product` theo thứ tự `ORDER BY id ASC` (tránh deadlock AB-BA), khóa `Voucher` (`FOR UPDATE`), ghi nhận `VoucherUsage` kiểm tra `max_uses_per_user`, và hỗ trợ header `Idempotency-Key` qua bảng `checkout_idempotencies`.
  - **2-Phase 3PL Dispatch:** Pha 1 mở ngắn giao dịch DB, kiểm tra điều kiện thanh toán (`ensure_order_paid_for_fulfillment`), kiểm tra chưa có vận đơn, thu thập dữ liệu rồi đóng giao dịch; Pha 2 gọi HTTP AhaMove/GHN bên ngoài DB transaction; Pha 3 mở giao dịch DB, khóa `SubOrder` và ghi `Shipment` (nếu có request song song đã tạo trước → xử lý idempotent an toàn).
  - **Refund Ledger:** Hủy đơn con đã thanh toán online hoặc nhận VNPay IPN muộn trên đơn đã hủy đều tạo bản ghi `RefundRecord` và chuyển trạng thái `REFUND_REQUIRED` / `PARTIALLY_REFUNDED` để đối soát hoàn tiền.
- **Phương án bị loại bỏ:**
  - *Redis Distributed Lock + Kafka Saga ngay từ đầu:* Tăng độ phức tạp vận hành (3 hệ thống phân tán) vượt quá yêu cầu quy mô hiện tại, dễ tạo split-brain khi chưa có đội SRE trực 24/7.
- **Hệ quả:** Đạt 100% tính nhất quán ACID trên 1 cụm PostgreSQL duy nhất (đã kiểm chứng bằng các bài test đa luồng `ThreadPoolExecutor` trong `pytest`).

---

## ADR-003: PostgreSQL `pgvector` + Gemini Embedding với Cách ly Không gian Vector

- **Bối cảnh:** Cần tìm kiếm ngữ nghĩa tiếng Việt (ví dụ: *"pizza không cay cho trẻ con"*, *"xốt cà chua Ý tự làm"*) kết hợp bộ lọc cứng (`max_price`, `fulfillment_type`, `district`, `is_open_now`) trong cùng 1 truy vấn SQL.
- **Quyết định:**
  - Lưu trực tiếp cột `embedding VECTOR(768)` và `embedding_provider` (`gemini-embedding-001` hoặc `offline-deterministic-v1`) trên bảng `products` trong PostgreSQL 16 + `pgvector`.
  - **Vector-space isolation:** Chỉ tính `cosine_distance` giữa các vector cùng `embedding_provider`; nếu provider truy vấn lệch với dữ liệu đang lưu (ví dụ khi bật/tắt `GEMINI_API_KEY` giữa chừng), tự động chuyển sang bộ tìm kiếm từ khóa tiếng Việt không dấu (`_lexical_fallback_search`) thay vì trả kết quả rác từ 2 không gian vector không tương thích.
  - Giới hạn timeout 5 giây cho Gemini SDK và cache LRU truy vấn.
- **Phương án bị loại bỏ:**
  - *External Vector DB (Pinecone/Qdrant/Milvus):* Tốn đồng bộ 2 pha (dual-write) khi Merchant bật/tắt bếp, đổi giá, hoặc Admin khóa gian hàng; khó lọc theo giờ mở cửa real-time.

---

## Non-Goals (Ngoài phạm vi phiên bản hiện tại)

1. **Chưa tích hợp thanh toán tiền thật & chuyển khoản ngân hàng tự động (Auto-Refund / Payout Bank Transfer):** Hệ thống hiện chỉ hỗ trợ VNPay Sandbox + bảng sổ cái `RefundRecord` để kế toán/vận hành đối soát hoàn tiền.
2. **Chưa xây dựng hệ thống Chat real-time (WebSocket) giữa khách hàng – bếp – tài xế:** Trạng thái đơn hàng được cập nhật qua Webhook 3PL và cơ chế polling thông minh (15 giây khi có đơn đang hoạt động).
3. **Chưa áp dụng Multi-region / Sharding / Microservices:** Kiến trúc Modular Monolith (FastAPI + PostgreSQL + SPA build tĩnh) được chủ đích chọn để giữ độ tin cậy cao và chi phí hạ tầng tối thiểu.
4. **Chưa tích hợp thuật toán định tuyến GPS thời gian thực:** Phí ship và ETA được ủy quyền trực tiếp cho 3PL Adapter (AhaMove v3 / GHN v2).

---

## Phân tích Điểm nghẽn & Kế hoạch Mở rộng 10× Scale

| Thành phần | Hiện tại (1× — đồ án / MVP) | Điểm nghẽn ở 10× (~500–1,000 req/s) | Giải pháp nâng cấp khi cần |
|---|---|---|---|
| **Rate Limiter** | In-memory sliding window trong từng worker FastAPI (`middleware.py`) | Không đồng bộ giới hạn giữa nhiều container/worker | Chuyển sang **Redis Sliding Window / Token Bucket** tại API Gateway (Traefik/Nginx) |
| **PostgreSQL Row Locks & Analytics** | 1 primary PostgreSQL 16 xử lý cả OLTP checkout và `GROUP BY` dashboard | Dashboard Admin/Merchant truy vấn nặng có thể tranh chấp I/O với checkout `FOR UPDATE` | Tách **Read Replica** cho Analytics & Storefront; thêm index composite `(store_id, status, created_at)` và materialized view theo ngày |
| **Vector Search (`pgvector`)** | Quét chính xác (exact cosine scan) phù hợp `< 10,000` SKU | Độ trễ tăng tuyến tính khi danh mục vượt `50,000+` sản phẩm | Tạo **HNSW index** (`vector_cosine_ops`) trên `products.embedding` và tách worker nền (Celery/ARQ) để re-embed khi chuyển provider |
| **Order TTL Expiry & VNPay QueryDR** | Endpoint thủ công/cron `POST /api/v1/admin/orders/expire-unpaid` | Phụ thuộc cron bên ngoài, chưa chủ động hỏi VNPay QueryDR khi mất IPN | Triển khai scheduled job nền (mỗi 2 phút) kết hợp **VNPay QueryDR** trước khi hủy đơn hết hạn |
| **Static Assets & SPA** | FastAPI phục vụ SPA build trong `backend/app/frontend/` | Tốn worker Python cho file tĩnh và hình ảnh món ăn | Đưa SPA + ảnh sản phẩm lên **CDN / Object Storage (Cloudflare R2 / S3)** |
