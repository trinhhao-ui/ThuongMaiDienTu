# Unopizza Backend (FastAPI + SQLModel + PostgreSQL/pgvector)

## Thiết lập nhanh

```powershell
# Quản lý dependency bằng uv (không cài pip global)
uv sync

# Chạy Alembic migrations (bật extension pgvector + tạo toàn bộ bảng)
uv run alembic upgrade head

# Nạp dữ liệu demo (3 cửa hàng, 21 món, voucher, đơn hàng & vận đơn mẫu)
uv run python -m app.seed_demo

# Re-index vector sau khi thêm GEMINI_API_KEY vào .env
uv run python -m app.seed_demo --reindex

# Chạy API server (phục vụ cả Swagger tại /docs và SPA build tại /)
uv run fastapi dev app/main.py --host 0.0.0.0 --port 8000
```

## Kiểm thử & Linting

```powershell
uv run ruff check app tests
uv run mypy app
uv run pytest -q
```
