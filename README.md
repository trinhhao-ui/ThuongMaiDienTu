# Unopizza — Hybrid O2O & E-Commerce Pizza Marketplace

Unopizza is a multi-vendor marketplace platform combining **real-time O2O fresh pizza delivery (`INSTANT`)** and **standard e-commerce DIY kits & ingredients (`STANDARD`)** in one unified application.

## Architecture Overview

| Layer | Technology | Highlights |
|---|---|---|
| **Backend API** | FastAPI + SQLModel + Alembic | RBAC (`CUSTOMER`, `MERCHANT`, `ADMIN`), ACID checkout with row-level `SELECT FOR UPDATE` stock & voucher locking, strict sub-order state machine |
| **Database & Vector Search** | PostgreSQL 16 + `pgvector` | 768-dim cosine similarity search (`<=>`) on `product.embedding` with structured filters (`max_price`, `fulfillment_type`, `district`, `is_open_now`) |
| **Frontend SPA** | React 19 + TypeScript + Vite + TanStack Router/Query + Tailwind CSS + shadcn/ui | Compiled directly into `backend/app/frontend/` and served by FastAPI on the same origin |
| **AI Search & Cross-Sell** | Gemini Embedding (`gemini-embedding-001`, 768-dim) | Automatic L2-normalized offline feature-hashing fallback when `GEMINI_API_KEY` is unset |
| **Payments** | VNPay Sandbox v2.1.0 (HMAC-SHA512 + idempotent IPN) & Mock Payment Simulator | `ENABLE_MOCK_PAYMENT=true` enables instant offline demo checkout; `COD` also supported |
| **3PL Logistics** | Dual-Carrier Adapter Pattern: **AhaMove Staging v3** (`INSTANT`) & **GHN Staging v2** (`STANDARD`) | Dynamic shipping quotes by district & parcel weight, `FOR UPDATE` dispatch, idempotent webhooks (`shipment_webhook_logs`), and offline Sandbox Simulator (`ENABLE_MOCK_SHIPPING=true`) |

### Core Hybrid O2O & E-Commerce Flows

1. **Dual Cart Architecture (`INSTANT` vs `STANDARD`)**:
   - **INSTANT cart** (fresh hot pizza): restricted to a **single store** per order (with explicit `replace_cart` confirmation when switching stores) and supports **Half-and-Half** (`base = max(half1, half2) + sum(modifiers)`).
   - **STANDARD cart** (DIY kits, frozen dough, sauces): supports **multi-store checkout** and automatically splits into independent `SubOrder` records per store with separate stock locking (`SELECT FOR UPDATE`), shipping fees, and merchant payouts.
2. **AI Semantic Search & Cross-Sell**:
   - Customers search with natural Vietnamese/English queries (e.g., *"pizza không cay cho trẻ con"*).
   - Store menus and the Pizza Configurator suggest relevant `STANDARD` items from the same store and push them straight into the `STANDARD` cart without disturbing the `INSTANT` cart.
3. **Voucher Stacking & Financial Reconciliation**:
   - Store vouchers apply first per sub-order; platform vouchers (`FIXED`, `PERCENT`, `FREESHIP`) allocate proportionally across sub-orders so `sum(sub_order.customer_paid) == order.grand_total` and `GMV = platform_fee + merchant_payout` (`reconciliation_diff == 0`).

---

## Seeded Demo Accounts

Running the idempotent seeder (`uv run python -m app.seed_demo`) creates 3 stores, 21 products (`INSTANT` & `STANDARD`), platform & store vouchers (`UNOPIZZA30K`, `UNOFREESHIP`, `NAPOLI15`, `CRAFT20K`), sample orders, and the following accounts:

| Role | Email | Password | Store / Notes |
|---|---|---|---|
| **Admin** | `admin@unopizza.vn` | `Password123!` | Platform GMV reconciliation, store approval, platform vouchers, user management |
| **Merchant 1** | `napoli@unopizza.vn` | `Password123!` | Napoli Woodfire Pizzeria (Quận 1, 15% commission) |
| **Merchant 2** | `saigoncraft@unopizza.vn` | `Password123!` | Saigon Craft Pizza & DIY (Quận 3, 12% commission) |
| **Merchant 3** | `romeartisan@unopizza.vn` | `Password123!` | Rome Artisan Kitchen (TP. Thủ Đức, 14% commission) |
| **Customer** | `customer@unopizza.vn` | `Password123!` | Pre-seeded default address + sample completed INSTANT & multi-store STANDARD orders |

---

## Local Setup & Run

### 1. Environment Configuration

Copy `.env.example` to `.env` and fill in your local secrets (never commit `.env`):

```bash
cp .env.example .env
```

> **Security Note:** In non-development environments (`FASTAPI_ENV` unset), `SECRET_KEY`, `DATABASE_URL` password, `FIRST_SUPERUSER_PASSWORD`, `VNPAY_HASH_SECRET`, and `SHIPPING_WEBHOOK_SECRET` must not use default placeholder values (`changethis`, `UNOPIZZA_SANDBOX_SECRET_KEY_123456`, `your-sandbox-hash-secret`, `unopizza-3pl-webhook-secret`, `replace-with-strong-webhook-secret`) or startup will raise `ValueError`.

### 2. Start PostgreSQL (`pgvector/pgvector:pg16`)

```bash
docker compose up -d db
```

### 3. Backend Setup, Migration & Demo Seed

```bash
cd backend
uv sync
uv run alembic upgrade head
uv run python -m app.seed_demo
```

### 4. Build Frontend SPA & Start App Server

```bash
cd frontend
npm install
npm run build   # builds SPA into backend/app/frontend/
```

Start the FastAPI backend (serves both `/api/v1/*` and the built SPA on `http://localhost:8000`):

```bash
cd backend
uv run fastapi dev app/main.py --host 0.0.0.0 --port 8000
```

For hot-reload frontend development, also run `npm run dev` in `frontend/` (`http://localhost:5173`).

---

## Testing & Verification

### Backend Quality & Tests

```bash
cd backend
uv run ruff check app tests
uv run mypy app
uv run pytest -q
```

> Note: `backend/tests/conftest.py` cleans tables after a full `pytest` session. Re-run `uv run python -m app.seed_demo` afterwards to restore demo data for local browsing.

### Frontend Lint & Production Build

```bash
cd frontend
npm run lint
npm run build
```

---

## 3PL Shipping Integrations (AhaMove v3 + GHN v2 + Sandbox Simulator)

Unopizza routes deliveries through a **Dual-Carrier Adapter Pattern** (`backend/app/services/shipping_service.py`):

- **`INSTANT` (Hot Fresh Pizza) → AhaMove Staging API v3**:
  - Estimate: `POST {AHAMOVE_API_URL}/v3/orders/estimates` (`service_id="SGN-BIKE"`).
  - Create Order: `POST {AHAMOVE_API_URL}/v3/orders`.
  - Webhook: `POST /api/v1/shipping/webhooks/ahamove` (requires `X-Webhook-Secret: <SHIPPING_WEBHOOK_SECRET>`).
- **`STANDARD` (DIY Kits & Ingredients) → GHN Staging API v2**:
  - Fee Quote: `POST {GHN_API_URL}/v2/shipping-order/fee` (`service_type_id=2`).
  - Create Order: `POST {GHN_API_URL}/v2/shipping-order/create`.
  - Webhook: `POST /api/v1/shipping/webhooks/ghn` (requires `X-Webhook-Secret: <SHIPPING_WEBHOOK_SECRET>`).
- **Offline Sandbox Simulator (`ENABLE_MOCK_SHIPPING=true`)**:
  - When `AHAMOVE_TOKEN` or `GHN_TOKEN` + `GHN_SHOP_ID` are unset, adapters automatically run the built-in Sandbox Simulator: dynamic zone + weight shipping quotes (`POST /api/v1/shipping/quote`), synthetic tracking codes (`AHA-...` / `GHN-...`), driver metadata, and live driver event simulation (`POST /api/v1/shipping/mock/simulate-event`) directly from the Merchant Portal.
  - All webhooks enforce `X-Webhook-Secret` HMAC comparison, `shipment_webhook_logs.idempotency_key` deduplication, and hierarchical row locking (`Order -> SubOrder -> Shipment`), syncing `DELIVERED/COMPLETED -> COMPLETED` (settling COD) and `CANCELLED -> CANCELLED` (restoring `STANDARD` inventory & vouchers).

### 3PL Environment Variables

| Variable | Default / Example | Purpose |
|---|---|---|
| `ENABLE_MOCK_SHIPPING` | `true` | Enables 3PL Sandbox Simulator fallback & Merchant UI webhook simulator buttons |
| `SHIPPING_WEBHOOK_SECRET` | `replace-with-strong-webhook-secret` | Shared secret verified via `X-Webhook-Secret` header on carrier webhooks |
| `AHAMOVE_API_URL` | `https://partner-apistg.ahamove.com` | AhaMove Staging v3 base URL |
| `AHAMOVE_TOKEN` | *(optional)* | Bearer token for live AhaMove Staging API calls |
| `GHN_API_URL` | `https://dev-online-gateway.ghn.vn/shiip/public-api` | GHN Staging v2 base URL |
| `GHN_TOKEN` | *(optional)* | GHN API token for live Staging v2 calls |
| `GHN_SHOP_ID` | *(optional)* | GHN Shop ID header (`ShopId`) |

---

## VNPay Sandbox & Mock Payment Fallback

- **VNPay Sandbox (v2.1.0)**: Configure `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`, `VNPAY_PAYMENT_URL`, and `VNPAY_RETURN_URL` in `.env`. Checkout generates a signed HMAC-SHA512 redirect URL (`POST /api/v1/payments/vnpay/create-url`), verifies return params (`GET /api/v1/payments/vnpay/return`), and handles idempotent IPN callbacks (`GET /api/v1/payments/vnpay/ipn`, returning `RspCode` `00`, `02`, `04`, `97`).
- **Mock Payment Fallback**: When `ENABLE_MOCK_PAYMENT=true` (default in local dev), customers can select **Mock Payment Simulator** at checkout to immediately settle an order (`POST /api/v1/payments/mock/complete`) without external network access. Setting `ENABLE_MOCK_PAYMENT=false` disables mock checkout (`400`) and returns `404` on the mock completion endpoint.

---

## Gemini Embedding (`gemini-embedding-001`) Reindex Workflow

Unopizza stores 768-dimensional L2-normalized vectors in `product.embedding` (`vector(768)`):

- **Without `GEMINI_API_KEY`**: Uses a deterministic L2-normalized offline feature-hashing embedder so semantic search and cross-sell work out of the box offline.
- **With `GEMINI_API_KEY` set in `.env`**: Uses Google's `gemini-embedding-001` (`output_dimensionality=768`, `RETRIEVAL_DOCUMENT` for products, `RETRIEVAL_QUERY` for search queries).

Whenever you add or rotate `GEMINI_API_KEY`, reindex all seeded product embeddings with:

```bash
cd backend
uv run python -m app.seed_demo --reindex
```

Newly created or updated products via the Merchant Portal are also reindexed automatically via FastAPI background tasks.

---

## Academic & Legal Notice

> **Môi trường học thuật & Thanh toán Sandbox — Không phát sinh giao dịch thật.**
>
> This project is developed strictly for academic / educational demonstration purposes:
> - All payment flows use VNPay Sandbox test credentials or the local Mock Payment Simulator; no real money or live payment processing occurs.
> - Seeded accounts, phone numbers, and addresses are synthetic mock data only (avoid entering real PII under Vietnam's Decree 13/2023/ND-CP on Personal Data Protection).
