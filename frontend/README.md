# Unopizza Frontend (React 19 + TypeScript + Vite + Tailwind + shadcn/ui)

## Thiết lập nhanh

```powershell
npm install

# Chạy dev server (hot-reload tại http://localhost:5173)
npm run dev

# Biên dịch production SPA vào backend/app/frontend/
npm run build
```

## Đồng bộ OpenAPI Client & Kiểm thử

```powershell
# Đồng bộ TypeScript SDK khi backend thay đổi schema/endpoint
npm run generate-client

# Lint & format với Biome
npm run lint

# Chạy E2E Chromium (khi backend đang chạy ở http://127.0.0.1:8000)
$env:PLAYWRIGHT_BASE_URL='http://127.0.0.1:8000'
npx playwright test tests/unopizza-e2e.spec.ts --project=chromium --no-deps --workers=1
```
