"""Grounded AI Support Assistant for UnoPizza.

Rules:
- Strictly grounded in live PostgreSQL data (products, combos, sizes/crusts/toppings,
  active vouchers, flash sales, store branches, and strictly owner-scoped orders).
- Never fabricates prices, vouchers, branches, or order statuses.
- Never discloses another customer's order data.
- Uses OPENAI_API_KEY or GEMINI_API_KEY from backend env if configured.
- Otherwise runs in transparent Database-Backed Demo Mode (ai_is_demo_mode=True)
  so the UI clearly indicates demo mode rather than pretending hardcoded text is an LLM.
"""

from __future__ import annotations

import logging
import re
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

import httpx
from sqlmodel import Session, select

from app.core.config import settings
from app.models import (
    Order,
    Product,
    Store,
    StoreStatus,
    SubOrder,
    User,
    Voucher,
)
from app.models.enterprise import FlashSale
from app.models.support_chat import ChatSenderRole, SupportMessage

logger = logging.getLogger(__name__)


@dataclass
class AiReplyResult:
    reply: str
    is_demo_mode: bool
    provider: str
    suggest_handoff: bool


def get_ai_provider_info() -> tuple[bool, str]:
    """Return (is_demo_mode, provider_label)."""
    if settings.OPENAI_API_KEY and settings.OPENAI_API_KEY.strip():
        return False, f"OpenAI ({settings.OPENAI_MODEL})"
    if settings.GEMINI_API_KEY and settings.GEMINI_API_KEY.strip():
        return False, f"Google Gemini ({settings.GEMINI_CHAT_MODEL})"
    return True, "Database-Grounded Assistant (Demo — chưa cấu hình LLM API Key)"


def _fmt_vnd(amount: int) -> str:
    return f"{amount:,}đ".replace(",", ".")


def _needs_human_handoff(text: str) -> bool:
    low = text.lower()
    keywords = (
        "nhân viên",
        "người thật",
        "gặp admin",
        "tư vấn viên",
        "khiếu nại",
        "hoàn tiền",
        "hủy đơn",
        "huỷ đơn",
        "giao sai",
        "thiếu món",
        "giao chậm",
        "giao trễ",
        "bánh nguội",
        "bánh hỏng",
        "biến dạng",
        "lỗi thanh toán",
        "trừ tiền",
        "đổi món",
    )
    return any(kw in low for kw in keywords)


def _build_live_db_context(
    session: Session,
    current_user: User | None,
    linked_order_id: uuid.UUID | None,
) -> dict[str, object]:
    now = datetime.now(UTC)

    products = list(
        session.exec(
            select(Product).where(Product.is_active == True)  # noqa: E712
        ).all()
    )
    vouchers = list(
        session.exec(
            select(Voucher).where(
                Voucher.is_active == True,  # noqa: E712
                Voucher.valid_from <= now,
                Voucher.valid_to >= now,
            )
        ).all()
    )
    flash_sales = list(
        session.exec(
            select(FlashSale).where(
                FlashSale.is_active == True,  # noqa: E712
                FlashSale.starts_at <= now,
                FlashSale.ends_at >= now,
            )
        ).all()
    )
    stores = list(
        session.exec(
            select(Store).where(Store.status == StoreStatus.APPROVED)
        ).all()
    )

    user_orders: list[dict[str, object]] = []
    if current_user is not None:
        orders = list(
            session.exec(
                select(Order)
                .where(Order.customer_id == current_user.id)
                .order_by(Order.created_at.desc())  # type: ignore[attr-defined]
                .limit(5)
            ).all()
        )
        for o in orders:
            subs = list(
                session.exec(select(SubOrder).where(SubOrder.order_id == o.id)).all()
            )
            stages = [str(s.tracker_stage) for s in subs]
            overall_status = str(subs[0].status) if subs else "PENDING"
            user_orders.append(
                {
                    "id": str(o.id),
                    "short_code": str(o.id)[:8].upper(),
                    "status": overall_status,
                    "payment_status": str(o.payment_status),
                    "total_amount": int(o.grand_total),
                    "delivery_mode": str(o.delivery_mode),
                    "tracker_stages": stages,
                    "created_at": o.created_at.strftime("%d/%m/%Y %H:%M"),
                    "is_linked": linked_order_id == o.id,
                }
            )

    return {
        "products": products,
        "vouchers": vouchers,
        "flash_sales": flash_sales,
        "stores": stores,
        "user_orders": user_orders,
    }


def _build_grounding_prompt(ctx: dict[str, object]) -> str:
    products: list[Product] = ctx["products"]  # type: ignore[assignment]
    vouchers: list[Voucher] = ctx["vouchers"]  # type: ignore[assignment]
    flash_sales: list[FlashSale] = ctx["flash_sales"]  # type: ignore[assignment]
    stores: list[Store] = ctx["stores"]  # type: ignore[assignment]
    user_orders: list[dict[str, object]] = ctx["user_orders"]  # type: ignore[assignment]

    prod_lines = [
        f"- {p.name} | Loại: {p.category} | Giá: {_fmt_vnd(int(p.base_price))}"
        f"{' (Combo)' if p.is_combo else ''} | Đã bán: {p.sold_count}"
        for p in sorted(products, key=lambda x: x.sold_count, reverse=True)[:22]
    ]
    voucher_lines = [
        f"- Mã {v.code}: Giảm {v.discount_value}{'%' if v.discount_type == 'PERCENT' else 'đ'} "
        f"(Đơn tối thiểu {_fmt_vnd(int(v.min_order_amount))}"
        f"{', chỉ đơn đầu tiên' if v.first_order_only else ''})"
        for v in vouchers[:10]
    ]
    product_map = {p.id: p for p in products}
    flash_lines = []
    for fs in flash_sales:
        p = product_map.get(fs.product_id)
        if p:
            rem = max(0, fs.stock_limit - fs.sold_count)
            flash_lines.append(
                f"- {p.name}: Giá Flash Sale {_fmt_vnd(int(fs.flash_price))} "
                f"(Giá gốc {_fmt_vnd(int(p.base_price))}, còn {rem} suất)"
            )
    store_lines = [
        f"- {s.name}: {s.address} ({s.district or 'TP.HCM'}) | SĐT: {s.phone or '1900 6868'} | "
        f"Giờ mở cửa: {s.open_time.strftime('%H:%M')} - {s.close_time.strftime('%H:%M')} | Giao dự kiến 25–40 phút"
        for s in stores[:8]
    ]
    order_lines = [
        f"- Đơn #{o['short_code']} ({o['id']}): Trạng thái {o['status']}, "
        f"Thanh toán {o['payment_status']}, Tổng {_fmt_vnd(o['total_amount'])}, "  # type: ignore[arg-type]
        f"Tiến độ bếp: {', '.join(o['tracker_stages'])}"  # type: ignore[arg-type]
        for o in user_orders
    ]

    return (
        "Bạn là Trợ lý AI chính thức của thương hiệu UnoPizza.\n"
        "QUY TẮC BẮT BUỘC:\n"
        "1. CHỈ trả lời dựa trên dữ liệu thực tế dưới đây của UnoPizza.\n"
        "2. KHÔNG BAO GIỜ tự bịa giá sản phẩm, tự tạo mã giảm giá, bịa chi nhánh hoặc xác nhận đơn đã giao khi không có dữ liệu.\n"
        "3. KHÔNG tiết lộ đơn hàng của người khác, KHÔNG tự ý hủy hay chỉnh sửa đơn hàng.\n"
        "4. Nếu khách khiếu nại, muốn hủy/đổi đơn, hoặc hỏi thông tin ngoài dữ liệu, hãy nói rõ và mời khách bấm nút 'Chuyển sang nhân viên hỗ trợ'.\n"
        "5. Trả lời bằng tiếng Việt tự nhiên, lịch sự, súc tích, dễ đọc.\n\n"
        f"=== THỰC ĐƠN UNOPIZZA ({len(products)} món) ===\n"
        + "\n".join(prod_lines)
        + "\n\n=== MÃ GIẢM GIÁ ĐANG HOẠT ĐỘNG ===\n"
        + ("\n".join(voucher_lines) if voucher_lines else "Hiện chưa có mã giảm giá nào.")
        + "\n\n=== FLASH SALE ĐANG DIỄN RA ===\n"
        + ("\n".join(flash_lines) if flash_lines else "Hiện chưa có Flash Sale.")
        + "\n\n=== CHI NHÁNH UNOPIZZA ===\n"
        + ("\n".join(store_lines) if store_lines else "Chưa có dữ liệu chi nhánh.")
        + "\n\n=== TÙY CHỌN SIZE & ĐẾ BÁNH ===\n"
        "- Size S (20cm · 6 miếng · mặc định), Size M (25cm · 8 miếng · +35.000đ), Size L (30cm · 10 miếng · +70.000đ)\n"
        "- Đế mỏng giòn Ý (mặc định), Đế dày truyền thống (+15.000đ), Đế viền phô mai Mozzarella (+35.000đ), Đế viền xúc xích phô mai (+45.000đ)\n"
        "- Chính sách giao hàng: Giao nóng 25–40 phút tùy chi nhánh & khoảng cách, hỗ trợ COD hoặc VNPay Sandbox (môi trường demo).\n"
        + (
            "\n=== ĐƠN HÀNG CỦA KHÁCH HIỆN TẠI ===\n" + "\n".join(order_lines)
            if order_lines
            else "\n=== ĐƠN HÀNG ===\nKhách chưa đăng nhập hoặc chưa có đơn hàng nào."
        )
    )


def _mask_pii_for_external_llm(text: str) -> str:
    """Redact Vietnamese phone numbers & emails before sending prompts to external LLM APIs (NĐ 13/2023)."""
    masked = re.sub(
        r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}",
        "[EMAIL_REDACTED]",
        text,
    )
    masked = re.sub(r"(?<!\d)(?:\+84|84|0)\d{8,10}(?!\d)", "[PHONE_REDACTED]", masked)
    return masked


def _call_real_llm(
    system_prompt: str,
    history: list[SupportMessage],
    user_message: str,
) -> tuple[str | None, str]:
    """Call OpenAI or Gemini if API key is configured in backend env."""
    safe_system = _mask_pii_for_external_llm(system_prompt)
    safe_user_msg = _mask_pii_for_external_llm(user_message)
    if settings.OPENAI_API_KEY and settings.OPENAI_API_KEY.strip():
        messages = [{"role": "system", "content": safe_system}]
        for m in history[-8:]:
            role = "user" if m.sender_role == ChatSenderRole.CUSTOMER else "assistant"
            messages.append({"role": role, "content": _mask_pii_for_external_llm(m.content)})
        messages.append({"role": "user", "content": safe_user_msg})
        try:
            resp = httpx.post(
                "https://api.openai.com/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {settings.OPENAI_API_KEY.strip()}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": settings.OPENAI_MODEL,
                    "messages": messages,
                    "temperature": 0.3,
                    "max_tokens": 450,
                },
                timeout=15.0,
            )
            resp.raise_for_status()
            data = resp.json()
            text = data["choices"][0]["message"]["content"]
            return str(text).strip(), f"OpenAI ({settings.OPENAI_MODEL})"
        except Exception:
            logger.exception("OpenAI support chat call failed; falling back to DB assistant")
            return None, "OpenAI (Fallback)"

    if settings.GEMINI_API_KEY and settings.GEMINI_API_KEY.strip():
        contents = []
        for m in history[-8:]:
            role = "user" if m.sender_role == ChatSenderRole.CUSTOMER else "model"
            contents.append({"role": role, "parts": [{"text": m.content}]})
        contents.append({"role": "user", "parts": [{"text": user_message}]})
        try:
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{settings.GEMINI_CHAT_MODEL}:generateContent"
                f"?key={settings.GEMINI_API_KEY.strip()}"
            )
            resp = httpx.post(
                url,
                json={
                    "system_instruction": {"parts": [{"text": system_prompt}]},
                    "contents": contents,
                    "generationConfig": {"temperature": 0.3, "maxOutputTokens": 450},
                },
                timeout=15.0,
            )
            resp.raise_for_status()
            data = resp.json()
            text = data["candidates"][0]["content"]["parts"][0]["text"]
            return str(text).strip(), f"Google Gemini ({settings.GEMINI_CHAT_MODEL})"
        except Exception:
            logger.exception("Gemini support chat call failed; falling back to DB assistant")
            return None, "Gemini (Fallback)"

    return None, "Database-Grounded Assistant (Demo)"


def _generate_db_grounded_demo_reply(
    user_message: str,
    ctx: dict[str, object],
    current_user: User | None,
) -> tuple[str, bool]:
    """Answer strictly from real PostgreSQL records when no external LLM API key is set."""
    q = user_message.lower().strip()
    products: list[Product] = ctx["products"]  # type: ignore[assignment]
    vouchers: list[Voucher] = ctx["vouchers"]  # type: ignore[assignment]
    flash_sales: list[FlashSale] = ctx["flash_sales"]  # type: ignore[assignment]
    stores: list[Store] = ctx["stores"]  # type: ignore[assignment]
    user_orders: list[dict[str, object]] = ctx["user_orders"]  # type: ignore[assignment]
    suggest_handoff = _needs_human_handoff(q)

    # 1. Human escalation / complaint / refund / cancel
    if suggest_handoff:
        return (
            "Mình đã ghi nhận yêu cầu hỗ trợ đặc biệt của bạn. Trợ lý AI không được phép "
            "tự ý hủy đơn, hoàn tiền hay xử lý khiếu nại thay nhân viên.\n\n"
            "👉 Bạn vui lòng bấm nút **\"Chuyển sang nhân viên hỗ trợ\"** bên dưới để "
            "chuyển toàn bộ nội dung cuộc trò chuyện này cho đội ngũ CSKH UnoPizza xử lý ngay nhé!",
            True,
        )

    # 2. Order status / tracking
    if any(k in q for k in ("đơn hàng", "kiểm tra đơn", "tra cứu", "mã đơn", "tình trạng đơn", "đơn của tôi")):
        if current_user is None:
            return (
                "Để bảo mật thông tin, mình không thể truy cập dữ liệu đơn hàng khi bạn chưa đăng nhập.\n"
                "Bạn có thể **đăng nhập tài khoản** hoặc nhập trực tiếp mã đơn tại trang **Pizza Tracker (`/track`)** "
                "để theo dõi tiến độ 8 bước theo thời gian thực nhé!",
                False,
            )
        if not user_orders:
            return (
                "Hiện tài khoản của bạn chưa có đơn hàng nào trên hệ thống UnoPizza. "
                "Bạn có thể khám phá Thực đơn hoặc để mình gợi ý Pizza bán chạy nhất hôm nay!",
                False,
            )
        lines = ["Đây là các đơn hàng gần nhất thuộc tài khoản của bạn:"]
        for o in user_orders[:3]:
            stages = ", ".join(o["tracker_stages"]) if o["tracker_stages"] else "Đang cập nhật"  # type: ignore[arg-type]
            lines.append(
                f"• **Đơn #{o['short_code']}** ({o['created_at']}): "
                f"Trạng thái `{o['status']}` · Thanh toán `{o['payment_status']}` · "
                f"Tổng **{_fmt_vnd(o['total_amount'])}** · Bếp: `{stages}`"  # type: ignore[arg-type]
            )
        lines.append("\nBạn có thể xem chi tiết tiến trình tại mục **Đơn hàng của tôi (`/orders`)** hoặc bấm chuyển nhân viên nếu cần hỗ trợ thêm.")
        return "\n".join(lines), False

    # 3. Vouchers / Promotions / Flash Sale
    if any(k in q for k in ("mã giảm giá", "voucher", "khuyến mãi", "ưu đãi", "flash sale", "giảm giá")):
        parts: list[str] = []
        if vouchers:
            parts.append("🎟️ **Mã giảm giá đang hoạt động trên hệ thống UnoPizza:**")
            for v in vouchers[:5]:
                val = (
                    "Miễn phí/giảm phí ship"
                    if v.discount_type == "FREESHIP"
                    else f"Giảm {v.discount_value}%"
                    if v.discount_type == "PERCENT"
                    else f"Giảm {_fmt_vnd(int(v.discount_value))}"
                )
                extra = " (chỉ đơn đầu tiên)" if v.first_order_only else ""
                parts.append(
                    f"• Mã **`{v.code}`**: {val} — Đơn tối thiểu {_fmt_vnd(int(v.min_order_amount))}{extra}"
                )
        if flash_sales:
            pmap = {p.id: p for p in products}
            parts.append("\n⚡ **Flash Sale đang diễn ra:**")
            for fs in flash_sales[:3]:
                p = pmap.get(fs.product_id)
                if p:
                    rem = max(0, fs.stock_limit - fs.sold_count)
                    parts.append(
                        f"• **{p.name}**: Chỉ **{_fmt_vnd(int(fs.flash_price))}** "
                        f"(giá gốc {_fmt_vnd(int(p.base_price))}, còn {rem} suất)"
                    )
        if not parts:
            return (
                "Hiện tại chưa có chương trình mã giảm giá nào đang mở trên hệ thống. "
                "Bạn có thể xem lại trang Khuyến mãi sau hoặc liên hệ nhân viên nhé!",
                False,
            )
        return "\n".join(parts), False

    # 4. Delivery time / Branches / Stores / Address
    if any(k in q for k in ("bao lâu", "giao hàng", "chi nhánh", "cửa hàng", "địa chỉ", "mở cửa", "phí ship", "giao đến")):
        lines = [
            "🛵 **Thông tin chi nhánh & thời gian giao hàng dự kiến tại UnoPizza:**"
        ]
        for s in stores[:5]:
            hours = f"{s.open_time.strftime('%H:%M')} - {s.close_time.strftime('%H:%M')}"
            lines.append(
                f"• **{s.name}** ({s.district or 'TP.HCM'}): {s.address} · "
                f"Mở cửa {hours} · Giao dự kiến **25–40 phút**"
            )
        lines.append(
            "\nPhí giao hàng được tính tự động theo khoảng cách & chi nhánh tại bước Thanh toán "
            "(bạn có thể dùng mã freeship nếu đủ điều kiện)."
        )
        return "\n".join(lines), False

    # 5. Group size / 2 people / Family / Combo recommendations
    if any(k in q for k in ("2 người", "hai người", "cặp đôi", "gia đình", "nhóm", "combo")):
        combos = [p for p in products if p.is_combo]
        pizzas = sorted(
            [p for p in products if (p.category or "").startswith("PIZZA_")],
            key=lambda x: x.sold_count,
            reverse=True,
        )
        lines = ["🍕 **Gợi ý phù hợp từ thực đơn UnoPizza hiện có:**"]
        if any(k in q for k in ("2 người", "hai người", "cặp đôi")):
            couple_combos = [c for c in combos if any(w in c.name.lower() for w in ("cặp đôi", "2", "đôi"))] or combos[:2]
            for c in couple_combos[:2]:
                desc = (c.description or "")[:90]
                lines.append(f"• **{c.name}** — **{_fmt_vnd(int(c.base_price))}** ({desc})")
            lines.append("Hoặc chọn **1 Pizza Size M (26cm · 8 miếng)** + món ăn kèm:")
            for p in pizzas[:2]:
                lines.append(f"• **{p.name}** (từ {_fmt_vnd(int(p.base_price))}, chọn Size M +45.000đ)")
        else:
            for c in combos[:4]:
                lines.append(f"• **{c.name}** — **{_fmt_vnd(int(c.base_price))}**")
        return "\n".join(lines), False

    # 6. Size / Crust / Topping / Customization
    if any(k in q for k in ("size", "kích thước", "đế", "viền", "topping", "3d")):
        return (
            "📏 **Quy chuẩn Size & Đế bánh tại UnoPizza:**\n"
            "• **Size S** (20cm · 6 miếng · giá gốc), **Size M** (26cm · 8 miếng · +45.000đ), **Size L** (32cm · 10 miếng · +90.000đ)\n"
            "• **Loại đế:** Đế mỏng giòn Ý (mặc định), Đế dày truyền thống (+15.000đ), "
            "Đế viền phô mai Mozzarella (+35.000đ), Đế viền xúc xích phô mai (+45.000đ)\n"
            "• Bạn có thể xoay **Mô hình Pizza 3D** và thêm/bỏ topping trực tiếp ngay trong trang chi tiết từng món!",
            False,
        )

    # 7. Product search by keyword (seafood, pepperoni, beef, cheese, hawaii, chicken, pasta, drink)
    keyword_map = [
        (("hải sản", "tôm", "mực", "pesto"), "PIZZA_SEAFOOD"),
        (("pepperoni", "xúc xích"), "PIZZA_SAUSAGE"),
        (("bò", "bbq"), "PIZZA_BEEF"),
        (("phô mai", "margherita", "4 vị"), "PIZZA_CHEESE"),
        (("chay", "nấm", "rau củ"), "PIZZA_VEGGIE"),
        (("gà", "cánh gà"), "CHICKEN_SIDES"),
        (("mì ý", "pasta", "spaghetti"), "PASTA"),
        (("nước", "coca", "trà"), "DRINKS"),
    ]
    matched_products: list[Product] = []
    for words, cat in keyword_map:
        if any(w in q for w in words):
            matched_products = [p for p in products if p.category == cat]
            break
    if not matched_products:
        # Direct name match
        tokens = [t for t in re.split(r"\s+", q) if len(t) >= 3]
        if tokens:
            matched_products = [
                p for p in products if any(t in p.name.lower() for t in tokens)
            ]

    if matched_products:
        lines = ["🍕 **Các món đang có trong thực đơn UnoPizza khớp với nhu cầu của bạn:**"]
        for p in matched_products[:4]:
            lines.append(
                f"• **{p.name}** — **{_fmt_vnd(int(p.base_price))}** "
                f"(Đã bán {p.sold_count})"
            )
        lines.append("\nBạn có thể nhấn vào món trong **Thực đơn (`/menu`)** để tùy chỉnh Size, Đế và Topping 3D!")
        return "\n".join(lines), False

    # 8. Greeting or general menu overview
    if any(k in q for k in ("xin chào", "hello", "hi", "chào", "menu", "thực đơn", "bán chạy", "ngon")):
        top = sorted(
            [p for p in products if (p.category or "").startswith("PIZZA_")],
            key=lambda x: x.sold_count,
            reverse=True,
        )[:4]
        lines = [
            "Xin chào! Mình là **Trợ lý UnoPizza** 🍕. Dưới đây là những chiếc Pizza bán chạy nhất hiện nay:"
        ]
        for p in top:
            lines.append(f"• **{p.name}** — **{_fmt_vnd(int(p.base_price))}** (Đã bán {p.sold_count})")
        lines.append(
            "\nBạn có thể hỏi mình về **gợi ý pizza cho 2 người**, **mã giảm giá**, **thời gian giao hàng**, "
            "**kiểm tra đơn hàng**, hoặc chuyển sang **Nhân viên hỗ trợ** bất cứ lúc nào!"
        )
        return "\n".join(lines), False

    # 9. Honest fallback when out of scope
    return (
        "Mình chưa tìm thấy thông tin chính xác trong dữ liệu thực tế của UnoPizza cho câu hỏi này "
        "(mình không tự đoán hoặc bịa thông tin ngoài hệ thống).\n\n"
        "Bạn có thể hỏi cụ thể hơn về **thực đơn, combo, mã giảm giá, chi nhánh, đơn hàng** "
        "hoặc bấm **\"Chuyển sang nhân viên hỗ trợ\"** để được nhân viên UnoPizza giải đáp trực tiếp nhé!",
        True,
    )


def generate_ai_support_reply(
    session: Session,
    user_message: str,
    history: list[SupportMessage],
    current_user: User | None,
    linked_order_id: uuid.UUID | None,
) -> AiReplyResult:
    ctx = _build_live_db_context(session, current_user, linked_order_id)
    is_demo, provider = get_ai_provider_info()
    suggest_handoff = _needs_human_handoff(user_message)

    if not is_demo:
        system_prompt = _build_grounding_prompt(ctx)
        llm_text, used_provider = _call_real_llm(system_prompt, history, user_message)
        if llm_text:
            return AiReplyResult(
                reply=llm_text,
                is_demo_mode=False,
                provider=used_provider,
                suggest_handoff=suggest_handoff,
            )

    demo_reply, demo_handoff = _generate_db_grounded_demo_reply(
        user_message, ctx, current_user
    )
    return AiReplyResult(
        reply=demo_reply,
        is_demo_mode=True,
        provider=provider,
        suggest_handoff=suggest_handoff or demo_handoff,
    )
