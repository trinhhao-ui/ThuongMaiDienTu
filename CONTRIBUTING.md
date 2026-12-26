# Hướng dẫn Cộng tác & Quy trình GitFlow — Nhóm Unopizza

## 1. Cấu trúc Nhánh (Branching Strategy)

| Nhánh | Vai trò | Quyền thao tác |
|---|---|---|
| `main` | Bản phát hành ổn định (nộp/bảo vệ đồ án) | **Đã khóa (Protected)** — Không push trực tiếp, chỉ merge qua Pull Request từ `develop` |
| `develop` | **Nhánh mặc định (Default)** — Tích hợp tính năng nhóm | Nhận Pull Request từ 4 nhánh thành viên sau khi qua review & test |
| `dev/ngan` | Nhánh phát triển của **Ngân** | Tạo từ `develop`, mở PR về `develop` |
| `dev/anh` | Nhánh phát triển của **Anh** | Tạo từ `develop`, mở PR về `develop` |
| `dev/quan` | Nhánh phát triển của **Quân** | Tạo từ `develop`, mở PR về `develop` |
| `dev/nguyen` | Nhánh phát triển của **Nguyên** | Tạo từ `develop`, mở PR về `develop` |

---

## 2. Quy trình Làm việc Hằng ngày

```powershell
# 1. Cập nhật nhánh develop mới nhất
git checkout develop
git pull origin develop

# 2. Chuyển sang nhánh cá nhân và đồng bộ từ develop
git checkout dev/<ten-cua-ban>
git merge develop

# 3. Code, chạy kiểm thử và commit theo chuẩn Conventional Commits
git add <files>
git commit -m "feat(cart): mô tả ngắn gọn thay đổi"
git push origin dev/<ten-cua-ban>
```

Sau khi push, mở **Pull Request** trên GitHub từ `dev/<ten-cua-ban>` → `develop`.

---

## 3. Quy ước Commit (Conventional Commits)

- `feat(<scope>): ...` — Tính năng mới (`feat(3pl): ...`, `feat(ui): ...`)
- `fix(<scope>): ...` — Sửa lỗi (`fix(checkout): ...`)
- `docs: ...` — Cập nhật tài liệu
- `test: ...` — Bổ sung hoặc cập nhật test
- `refactor: ...` — Tối ưu code không đổi hành vi

---

## 4. Checklist Bắt buộc trước khi Mở Pull Request

- [ ] **Không commit file `.env`** hoặc API key / mật khẩu thật (chỉ cập nhật `.env.example` nếu thêm biến mới).
- [ ] Backend pass: `uv run ruff check app tests`, `uv run mypy app`, `uv run pytest -q`.
- [ ] Frontend pass: `npm run lint`, `npm run build` (nếu có đổi API backend, chạy `npm run generate-client` trước).
- [ ] Nếu thay đổi model DB, đã tạo Alembic migration có cả `upgrade()` và `downgrade()`.
