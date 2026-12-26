# Unopizza — Sàn Thương mại Điện tử Pizza Mô hình Lai (Hybrid O2O & E-Commerce)

**Unopizza** là đồ án môn **Thương mại Điện tử** (ngành CNTT), xây dựng nền tảng Multi-vendor Marketplace vận hành song song hai luồng kinh doanh trên cùng một hệ thống:
1. **Pizza tươi giao nóng tức thời (`INSTANT` — O2O):** Tùy biến *Pizza Configurator* (Size, Đế, Viền, Topping, ghép **Half-and-Half**), giới hạn 1 cửa hàng / 1 đơn, gọi giao hàng hỏa tốc qua **AhaMove v3**.
2. **Nguyên liệu & Bộ tự làm tại nhà (`STANDARD` — E-Commerce):** Đế bánh cấp đông, phô mai, xốt San Marzano, *DIY Pizza Kit*; quản lý tồn kho nguyên tử (`ACID`), cho phép mua gộp nhiều gian hàng trong 1 phiên thanh toán và tự tách đơn con (`sub_orders`), giao hàng qua **GHN v2**.

Xem chi tiết thiết kế kiến trúc, ERD và luồng nghiệp vụ tại [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

---

## Tính năng nổi bật

| Nhóm | Chi tiết triển khai |
|---|---|
| **3 Vai trò (RBAC)** | **Customer** (khám phá, cấu hình bánh, 2 giỏ hàng, sổ địa chỉ, đặt lại đơn 1 chạm, theo dõi timeline 4 bước, đánh giá), **Merchant** (đăng ký gian hàng, bật/tắt bếp, CRUD menu/modifiers/tồn kho, gọi 3PL, đối soát), **Admin** (duyệt quán, cấu hình hoa hồng riêng từng quán, voucher sàn, dashboard GMV & thống kê lý do hủy). |
| **Dual Cart & Cross-sell** | Tách biệt *Giỏ Giao Ngay (`INSTANT`)* và *Giỏ Nguyên Liệu (`STANDARD`)*. Gợi ý chéo xốt/DIY Kit cùng quán luôn đẩy vào Giỏ Nguyên Liệu riêng. |
| **ACID Checkout & State Machine** | Khóa dòng `SELECT ... FOR UPDATE` chống race condition âm kho, vượt lượt voucher và double-cancel; lưu snapshot giá & tách bạch 3 trường đối soát (`customer_paid`, `platform_fee`, `merchant_payout`). |
| **Thanh toán trực tuyến** | Tích hợp **VNPay Sandbox v2.1.0** (`HMAC-SHA512` + IPN idempotent) + **COD** + **Mock Payment Simulator** (`ENABLE_MOCK_PAYMENT=true`) để demo offline an toàn. |
| **Giao hàng bên thứ 3 (3PL)** | Mô hình Adapter Lai: **AhaMove v3** (`INSTANT`) + **GHN v2** (`STANDARD`), tính phí ship động theo quận & trọng lượng, tạo mã vận đơn, nhận Webhook đồng bộ trạng thái (`PICKED_UP → DELIVERED`) có chống trùng lặp & ẩn PII. |
| **AI Semantic Search** | Tìm kiếm món ăn bằng ngôn ngữ tự nhiên tiếng Việt trên **PostgreSQL + `pgvector`** kết hợp **Gemini Embedding (`gemini-embedding-001`, 768 chiều)** và bộ lọc cứng (`max_price`, `fulfillment_type`, `district`, `is_open_now`). |

---

## Công nghệ sử dụng (Tech Stack)

- **Backend:** Python 3.14, FastAPI, SQLModel, Alembic, `uv`, `pgvector`, `google-genai`, `httpx`
- **Database:** PostgreSQL 16 + extension `pgvector`
- **Frontend:** React 19, TypeScript, Vite, TanStack Router & Query, Tailwind CSS, `shadcn/ui`, Biome
- **Testing:** `pytest` (114 test tự động), `ruff`, `mypy --strict`, Playwright Chromium E2E

---

## Hướng dẫn Cài đặt & Chạy Local

### 1. Tạo file biến môi trường `.env`
```powershell
Copy-Item .env.example .env
```
*(Chỉnh `SECRET_KEY`, `POSTGRES_PASSWORD`, `FIRST_SUPERUSER_PASSWORD` trong `.env`. Không bao giờ commit `.env` lên GitHub.)*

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
| **Admin** | `admin@unopizza.vn` | Quản trị sàn, duyệt quán, đối soát GMV, quản lý voucher sàn |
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
> - Dữ liệu tài khoản, SĐT và địa chỉ là dữ liệu giả lập; log ứng dụng và log webhook 3PL đều tự động ẩn PII theo tinh thần **Nghị định 13/2023/NĐ-CP** về Bảo vệ dữ liệu cá nhân.
