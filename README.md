# Unopizza — Hệ thống Thương mại Điện tử Chuỗi Cửa Hàng F&B (D2C Chain Store + O2O)

**Unopizza** là nền tảng thương mại điện tử D2C đa chi nhánh kết hợp O2O vận hành song song hai chuỗi cung ứng trên cùng một hệ thống:
1. **Pizza tươi giao nóng tức thời (`INSTANT` — O2O):** Tùy biến *3D Pizza Builder* & *Pizza Configurator* (Size, Đế, Viền, Topping, ghép **Half-and-Half**), tự động định tuyến chi nhánh gần nhất trong bán kính 10km (Haversine), giao hỏa tốc 20–35 phút qua đội giao hàng nội bộ / **AhaMove v3**; kết hợp đặt bàn & đặt tiệc tại quán theo sức chứa chi nhánh.
2. **Nguyên liệu & Bộ tự làm tại nhà (`STANDARD` — E-Commerce):** Đế bánh cấp đông, phô mai, xốt San Marzano, *DIY Pizza Kit*; quản lý tồn kho nguyên tử (`ACID` + `BOM`), giao liên quận/tỉnh qua **GHN v2**.

Tài liệu kỹ thuật chi tiết:
- Kiến trúc, ERD & State Machine: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- Quyết định Kiến trúc, Non-goals & 10× Scale: [docs/ADR.md](./docs/ADR.md)
- Sổ tay Vận hành & Xử lý Sự cố (Runbook): [docs/RUNBOOK.md](./docs/RUNBOOK.md)

---

## Bài toán & Tác động Đo lường (Problem & Measured Metrics)

Các sàn F&B truyền thống thường tách rời kênh giao đồ ăn nóng và kênh bán nguyên liệu đóng gói, dẫn đến đứt gãy trải nghiệm mua kèm (cross-sell) hoặc sai lệch đối soát công nợ khi tách đơn đa gian hàng. Unopizza giải quyết trực tiếp bằng kiến trúc Dual Cart + Sub-order Splitting + ACID Ledger:

| Hạng mục kiểm chứng | Kết quả đo thực tế |
|---|---|
| **Độ chính xác đối soát tài chính** | `reconciliation_diff = 0 VND` (tính hoa hồng `Decimal ROUND_HALF_UP`, hạch toán riêng `store_shipping_subsidy` và `platform_shipping_subsidy`, sổ cái hoàn tiền `RefundRecord`). |
| **An toàn đồng thời (Concurrency)** | 0 lỗi âm kho / vượt lượt voucher / double-checkout / double-cancel nhờ `SELECT ... FOR UPDATE` trên `Cart → Product (ORDER BY id) → Voucher` và `Idempotency-Key`. |
| **Tách biệt khóa DB & 3PL I/O** | 2-Phase 3PL Dispatch không giữ row lock PostgreSQL trong lúc gọi HTTP AhaMove/GHN; webhook hỗ trợ xác thực `HMAC-SHA256` (`X-Webhook-Signature`). |
| **Chất lượng mã nguồn & Kiểm thử** | **122/122 `pytest` passed**, **`ruff` 0 lỗi**, **`mypy --strict` 0 lỗi (60 files)**, **Biome lint 0 lỗi**, **0 Business/UI God Files > 500 LOC**. |
| **Hiệu năng đóng gói SPA (Vite)** | Bundle chính `570 kB` (`178 kB gzip`), loại bỏ hoàn toàn Devtools khỏi production build, hỗ trợ Guest Browsing không bị tường đăng nhập chặn. |

---

## Tính năng nổi bật

| Nhóm | Chi tiết triển khai |
|---|---|
| **3 Vai trò (RBAC) + Guest Mode** | **Khách vãng lai** (duyệt trang chủ, tìm kiếm AI, xem thực đơn quán & đánh giá không cần đăng nhập), **Customer** (cấu hình Half-and-Half, 2 giỏ hàng, sổ địa chỉ, thanh toán lại VNPay, đặt lại đơn 1 chạm, timeline 4 bước, đánh giá 5 sao), **Merchant** (đăng ký gian hàng, bật/tắt bếp, CRUD menu/modifiers/voucher/tồn kho, gọi 3PL, đối soát theo khoảng ngày), **Admin** (duyệt quán, cấu hình hoa hồng, voucher sàn, dashboard GMV & Net Platform Revenue, dọn đơn online quá hạn TTL). |
| **Dual Cart & Cross-sell** | Tách biệt *Giỏ Giao Ngay (`INSTANT`)* và *Giỏ Nguyên Liệu (`STANDARD`)*. Gợi ý chéo xốt/DIY Kit cùng quán tự đẩy vào Giỏ Nguyên Liệu riêng. |
| **ACID Checkout & State Machine** | Khóa `Cart`, `Product`, `Voucher` nguyên tử, hỗ trợ `Idempotency-Key`, giới hạn `max_uses_per_user`, chặn bếp xử lý đơn online chưa thanh toán (`UNPAID`), tự động hoàn kho/voucher khi thanh toán thất bại hoặc quá hạn TTL. |
| **Thanh toán trực tuyến** | **VNPay Sandbox v2.1.0** (`HMAC-SHA512`, `vnp_ExpireDate` 15 phút, IPN idempotent, xử lý IPN muộn sang `REFUND_REQUIRED`) + **COD** + **Mock Payment** (mặc định `False` ở production). |
| **Giao hàng bên thứ 3 (3PL)** | **AhaMove v3** (`INSTANT`) & **GHN v2** (`STANDARD`), tính phí ship động theo quận & trọng lượng, 2-phase dispatch, webhook idempotent (`HMAC-SHA256`), ánh xạ `delivery_fail → DELIVERY_FAILED` không hoàn kho sớm, tự động ẩn PII. |
| **AI Semantic Search** | Tìm kiếm món ăn tiếng Việt trên **PostgreSQL + `pgvector`** với **Gemini Embedding (`gemini-embedding-001`, 768d)**, cách ly không gian vector theo `embedding_provider`, fallback từ khóa không dấu và bộ lọc cứng (`max_price`, `fulfillment_type`, `district`, `is_open_now`). |

---

## Công nghệ sử dụng (Tech Stack)

- **Backend:** Python 3.14, FastAPI, SQLModel, Alembic (9 migrations), `uv`, `pgvector`, `google-genai`, `httpx`
- **Database:** PostgreSQL 16 + extension `pgvector`
- **Frontend:** React 19, TypeScript, Vite, TanStack Router & Query, Tailwind CSS, `shadcn/ui`, Biome
- **Testing & CI:** `pytest` (122 tests), `ruff`, `mypy --strict`, Biome, Playwright Chromium E2E, GitHub Actions (`main`, `develop`)

---

## Hướng dẫn Cài đặt & Chạy Local

### 1. Tạo file biến môi trường `.env`
```powershell
Copy-Item .env.example .env
```
*(Thay thế toàn bộ giá trị `replace-with-strong-*` trong `.env`. Không bao giờ commit `.env` lên GitHub. Ngoài môi trường `FASTAPI_ENV=development`, ứng dụng tự động từ chối khởi động nếu dùng secret mặc định hoặc bật Mock Payment/Shipping.)*

### 2. Khởi chạy PostgreSQL (`pgvector/pgvector:pg16`)
```powershell
docker compose up -d db
```

### 3. Cài đặt Backend, chạy Migration & Seed dữ liệu mẫu
```powershell
cd backend
uv sync
uv run alembic upgrade head
uv run python -m app.seed_demo
```

### 4. Build Frontend & Khởi chạy ứng dụng
```powershell
cd frontend
npm install
npm run build   # Biên dịch SPA vào backend/app/frontend/
```

Khởi chạy server FastAPI (phục vụ đồng thời API `/api/v1/*` và giao diện web tại `http://localhost:8000`):
```powershell
cd backend
uv run fastapi dev app/main.py --host 0.0.0.0 --port 8000
```

---

## Tài khoản Demo (được tạo tự động bởi `seed_demo.py`)

Mật khẩu chung cho toàn bộ tài khoản mẫu: **`Password123!`**

| Vai trò | Email | Mô tả |
|---|---|---|
| **Admin** | `admin@unopizza.vn` | Quản trị sàn, duyệt quán, đối soát GMV & Net Revenue, quản lý voucher sàn |
| **Merchant 1** | `napoli@unopizza.vn` | Napoli Woodfire Pizzeria (Quận 1 — Hoa hồng 15%) |
| **Merchant 2** | `saigoncraft@unopizza.vn` | Saigon Craft Pizza & DIY (Quận 3 — Hoa hồng 12%) |
| **Merchant 3** | `romeartisan@unopizza.vn` | Rome Artisan Kitchen (TP. Thủ Đức — Hoa hồng 14%) |
| **Customer** | `customer@unopizza.vn` | Khách hàng mẫu (có sẵn sổ địa chỉ, đơn `INSTANT` & đơn đa shop `STANDARD`) |

---

## Kiểm thử & Kiểm tra Chất lượng

```powershell
# Backend (từ thư mục backend/)
uv run ruff check app tests
uv run mypy app
uv run pytest -q
uv run python -m app.seed_demo   # Nạp lại dữ liệu demo sau khi pytest dọn DB

# Frontend (từ thư mục frontend/)
npm run lint
npm run build

# E2E Chromium (khi backend đang chạy ở http://127.0.0.1:8000)
$env:PLAYWRIGHT_BASE_URL='http://127.0.0.1:8000'
npx playwright test tests/unopizza-e2e.spec.ts --project=chromium --no-deps --workers=1
```

---

## Quy trình Làm việc Nhóm (GitFlow — 4 Thành viên)

Chi tiết xem tại [CONTRIBUTING.md](./CONTRIBUTING.md):
- **`main` (đã khóa):** Bản ổn định để nộp/bảo vệ đồ án; chỉ nhận Pull Request từ `develop`.
- **`develop` (nhánh mặc định):** Nhánh tích hợp chung của nhóm.
- **4 nhánh thành viên:** `dev/ngan`, `dev/anh`, `dev/quan`, `dev/nguyen`.

---

## Lưu ý Học thuật & Tuân thủ Pháp lý Việt Nam

> **Môi trường học thuật & Thanh toán Sandbox — Không phát sinh giao dịch thật.**
> - Toàn bộ thanh toán sử dụng VNPay Sandbox / Mock Payment Simulator; giao hàng 3PL sử dụng AhaMove/GHN Staging hoặc 3PL Simulator.
> - Dữ liệu tài khoản, SĐT và địa chỉ là dữ liệu giả lập; log ứng dụng, API đánh giá công khai và log webhook 3PL đều tự động ẩn PII, hỗ trợ ẩn danh hóa khi xóa tài khoản theo tinh thần **Nghị định 13/2023/NĐ-CP** về Bảo vệ dữ liệu cá nhân.
