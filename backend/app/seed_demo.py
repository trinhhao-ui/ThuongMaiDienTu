"""Idempotent demo data seeder for Unopizza marketplace.

Usage:
    uv run python -m app.seed_demo
    uv run python -m app.seed_demo --reindex
"""

import argparse
import logging
import uuid
from datetime import UTC, datetime, time, timedelta

from sqlmodel import Session, col, select

from app import crud
from app.core.db import engine, init_db
from app.models.cart import CartItemAdd
from app.models.catalog import FulfillmentType, Modifier, ModifierGroup, Product
from app.models.order import (
    CheckoutRequest,
    Order,
    OrderStatus,
    PaymentMethod,
    PaymentStatus,
    SubOrder,
)
from app.models.review import Review
from app.models.shipping import CarrierStatus, Shipment, ShippingCarrier
from app.models.store import Store, StoreStatus
from app.models.user import User, UserAddress, UserCreate, UserRole
from app.models.voucher import DiscountType, Voucher, VoucherScope
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from app.services.embedding_service import build_product_embedding_text, embed_text
from app.services.state_machine import transition_sub_order_status

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


def _get_or_create_user(
    session: Session,
    *,
    email: str,
    password: str,
    full_name: str,
    role: UserRole,
    phone: str,
    is_superuser: bool = False,
) -> User:
    existing = crud.get_user_by_email(session=session, email=email)
    if existing:
        return existing
    return crud.create_user(
        session=session,
        user_create=UserCreate(
            email=email,
            password=password,
            full_name=full_name,
            role=role,
            phone=phone,
            is_superuser=is_superuser,
        ),
    )


def _get_or_create_store(
    session: Session,
    *,
    owner: User,
    name: str,
    description: str,
    address: str,
    district: str,
    district_code: str,
    cover_image_url: str,
    open_time: time,
    close_time: time,
    commission_rate: float,
) -> Store:
    existing = session.exec(select(Store).where(Store.owner_id == owner.id)).first()
    if existing:
        changed = False
        if not existing.cover_image_url:
            existing.cover_image_url = cover_image_url
            changed = True
        if not existing.district_code:
            existing.district_code = district_code
            changed = True
        if changed:
            session.add(existing)
            session.commit()
            session.refresh(existing)
        return existing
    store = Store(
        owner_id=owner.id,
        name=name,
        description=description,
        address=address,
        district=district,
        district_code=district_code,
        cover_image_url=cover_image_url,
        open_time=open_time,
        close_time=close_time,
        is_accepting_orders=True,
        status=StoreStatus.APPROVED,
        commission_rate=commission_rate,
    )
    session.add(store)
    session.commit()
    session.refresh(store)
    return store


def _ensure_pizza_modifiers(session: Session, product: Product) -> None:
    existing = session.exec(
        select(ModifierGroup).where(ModifierGroup.product_id == product.id)
    ).first()
    if existing:
        return

    size_group = ModifierGroup(
        product_id=product.id,
        name="Kích cỡ bánh (Size)",
        is_required=True,
        min_select=1,
        max_select=1,
    )
    crust_group = ModifierGroup(
        product_id=product.id,
        name="Đế & Viền bánh",
        is_required=True,
        min_select=1,
        max_select=1,
    )
    topping_group = ModifierGroup(
        product_id=product.id,
        name="Topping thêm",
        is_required=False,
        min_select=0,
        max_select=3,
    )
    session.add_all([size_group, crust_group, topping_group])
    session.flush()

    session.add_all(
        [
            Modifier(group_id=size_group.id, name="Size M (9 inch)", price_delta=0),
            Modifier(group_id=size_group.id, name="Size L (12 inch)", price_delta=45_000),
            Modifier(group_id=crust_group.id, name="Đế mỏng giòn Ý", price_delta=0),
            Modifier(group_id=crust_group.id, name="Đế tươi truyền thống", price_delta=0),
            Modifier(group_id=crust_group.id, name="Viền phô mai kéo sợi", price_delta=35_000),
            Modifier(group_id=topping_group.id, name="Thêm phô mai Mozzarella", price_delta=25_000),
            Modifier(group_id=topping_group.id, name="Xúc xích Pepperoni", price_delta=30_000),
            Modifier(group_id=topping_group.id, name="Nấm hương tươi", price_delta=20_000),
        ]
    )
    session.commit()


def _get_or_create_product(
    session: Session,
    *,
    store: Store,
    name: str,
    description: str,
    fulfillment_type: FulfillmentType,
    base_price: int,
    stock_quantity: int | None = None,
    is_half_eligible: bool = False,
    image_url: str | None = None,
    weight_grams: int = 500,
    reindex: bool = False,
) -> Product:
    existing = session.exec(
        select(Product).where(Product.store_id == store.id, Product.name == name)
    ).first()
    if existing:
        changed = False
        if image_url and not existing.image_url:
            existing.image_url = image_url
            changed = True
        if existing.weight_grams != weight_grams:
            existing.weight_grams = weight_grams
            changed = True
        if reindex or existing.embedding is None:
            existing.embedding = embed_text(
                build_product_embedding_text(existing, store.name), "RETRIEVAL_DOCUMENT"
            )
            changed = True
        if changed:
            session.add(existing)
            session.commit()
            session.refresh(existing)
        return existing

    prod = Product(
        store_id=store.id,
        name=name,
        description=description,
        image_url=image_url,
        fulfillment_type=fulfillment_type,
        base_price=base_price,
        stock_quantity=stock_quantity,
        weight_grams=weight_grams,
        is_half_eligible=is_half_eligible,
        is_active=True,
    )
    prod.embedding = embed_text(
        build_product_embedding_text(prod, store.name), "RETRIEVAL_DOCUMENT"
    )
    session.add(prod)
    session.commit()
    session.refresh(prod)

    if fulfillment_type == FulfillmentType.INSTANT:
        _ensure_pizza_modifiers(session, prod)
    return prod


def _get_or_create_voucher(
    session: Session,
    *,
    code: str,
    scope: VoucherScope,
    store_id: uuid.UUID | None = None,
    discount_type: DiscountType,
    discount_value: int,
    min_order_amount: int,
    max_discount: int | None,
    usage_limit: int,
) -> Voucher:
    existing = session.exec(select(Voucher).where(Voucher.code == code)).first()
    if existing:
        return existing
    now = datetime.now(UTC)
    v = Voucher(
        code=code,
        scope=scope,
        store_id=store_id,
        discount_type=discount_type,
        discount_value=discount_value,
        min_order_amount=min_order_amount,
        max_discount=max_discount,
        usage_limit=usage_limit,
        used_count=0,
        valid_from=now - timedelta(days=7),
        valid_to=now + timedelta(days=90),
    )
    session.add(v)
    session.commit()
    session.refresh(v)
    return v


def seed_demo_data(*, reindex: bool = False) -> None:
    with Session(engine) as session:
        init_db(session)

        # 1. Demo Users (Admin, 3 Merchants, 1 Customer)
        _get_or_create_user(
            session,
            email="admin@unopizza.vn",
            password="Password123!",
            full_name="Unopizza Admin",
            role=UserRole.ADMIN,
            phone="0900000001",
            is_superuser=True,
        )
        m1 = _get_or_create_user(
            session,
            email="napoli@unopizza.vn",
            password="Password123!",
            full_name="Chef Marco (Napoli)",
            role=UserRole.MERCHANT,
            phone="0901110001",
        )
        m2 = _get_or_create_user(
            session,
            email="saigoncraft@unopizza.vn",
            password="Password123!",
            full_name="Chef Minh (Saigon Craft)",
            role=UserRole.MERCHANT,
            phone="0901110002",
        )
        m3 = _get_or_create_user(
            session,
            email="romeartisan@unopizza.vn",
            password="Password123!",
            full_name="Chef Linh (Rome Artisan)",
            role=UserRole.MERCHANT,
            phone="0901110003",
        )
        customer = _get_or_create_user(
            session,
            email="customer@unopizza.vn",
            password="Password123!",
            full_name="Nguyễn Minh Anh",
            role=UserRole.CUSTOMER,
            phone="0908889999",
        )

        # Ensure customer default address
        if not session.exec(
            select(UserAddress).where(UserAddress.user_id == customer.id)
        ).first():
            session.add(
                UserAddress(
                    user_id=customer.id,
                    recipient_name="Nguyễn Minh Anh",
                    phone="0908889999",
                    address_line="120 Nguyễn Huệ",
                    district="Quận 1",
                    city="TP.HCM",
                    is_default=True,
                )
            )
            session.commit()

        # 2. 3 Realistic Stores
        store_napoli = _get_or_create_store(
            session,
            owner=m1,
            name="Napoli Woodfire Pizzeria",
            description="Pizza nướng củi chuẩn Ý Napoli & nguyên liệu nhập khẩu trực tiếp",
            address="88 Pasteur, Bến Nghé",
            district="Quận 1",
            district_code="Q1",
            cover_image_url="/images/store-napoli.svg",
            open_time=time(0, 0),
            close_time=time(23, 59, 59),
            commission_rate=0.15,
        )
        store_craft = _get_or_create_store(
            session,
            owner=m2,
            name="Saigon Craft Pizza & DIY",
            description="Pizza thủ công sáng tạo vị Việt - Ý & Bộ DIY tự nướng tại nhà",
            address="45 Võ Văn Tần",
            district="Quận 3",
            district_code="Q3",
            cover_image_url="/images/store-saigon.svg",
            open_time=time(0, 0),
            close_time=time(23, 59, 59),
            commission_rate=0.12,
        )
        store_rome = _get_or_create_store(
            session,
            owner=m3,
            name="Rome Artisan Kitchen",
            description="Pizza phô mai béo ngậy thân thiện trẻ nhỏ & xốt tươi thủ công",
            address="12 Thảo Điền",
            district="TP. Thủ Đức",
            district_code="TD",
            cover_image_url="/images/store-rome.svg",
            open_time=time(0, 0),
            close_time=time(23, 59, 59),
            commission_rate=0.14,
        )

        # 3. 21 Products across INSTANT & STANDARD (with local media & parcel weights)
        catalog_specs = [
            # Store 1: Napoli Woodfire
            (store_napoli, "Pizza Margherita Phô Mai Tươi", "Pizza cà chua San Marzano, phô mai mozzarella tươi và lá húng quế, không cay, thích hợp cho trẻ em", FulfillmentType.INSTANT, 165_000, None, True, "/images/pizza-margherita.svg", 600),
            (store_napoli, "Pizza Pepperoni Cổ Điển", "Xúc xích Pepperoni Ý nướng giòn, phô mai mozzarella kéo sợi và xốt cà chua", FulfillmentType.INSTANT, 195_000, None, True, "/images/pizza-pepperoni.svg", 650),
            (store_napoli, "Pizza Hải Sản Xốt Pesto", "Tôm sú, mực tươi, nghêu kết hợp xốt pesto húng quế thơm lừng", FulfillmentType.INSTANT, 235_000, None, True, "/images/pizza-seafood.svg", 680),
            (store_napoli, "Pizza Diavola Ớt Cay Nồng", "Xúc xích cay salami, ớt jalapeno và dầu ớt Ý dành cho tín đồ ăn cay", FulfillmentType.INSTANT, 210_000, None, True, "/images/pizza-pepperoni.svg", 640),
            (store_napoli, "Chai Xốt Cà Chua San Marzano 350ml", "Xốt cà chua Ý nguyên chất đóng chai thủy tinh, dùng làm pizza hoặc mì Ý tại nhà", FulfillmentType.STANDARD, 85_000, 40, False, "/images/sauce-jar.svg", 550),
            (store_napoli, "Set 3 Đế Bánh Pizza Ủ Lạnh 48h", "Đế bánh bột mì Tipo 00 ủ lạnh 48 giờ cấp đông, nướng 7 phút giòn tan", FulfillmentType.STANDARD, 115_000, 30, False, "/images/dough-pack.svg", 1200),
            (store_napoli, "Dầu Ô Liu Ớt Tỏi Napoli 250ml", "Dầu ô liu nguyên chất ngâm ớt khô và tỏi nướng thơm lừng", FulfillmentType.STANDARD, 95_000, 25, False, "/images/sauce-jar.svg", 450),
            # Store 2: Saigon Craft
            (store_craft, "Pizza Bò Bằm Phô Mai Bắp Ngọt", "Thịt bò bằm xốt BBQ dịu nhẹ, bắp ngọt và phô mai không cay rất hợp trẻ con", FulfillmentType.INSTANT, 175_000, None, True, "/images/pizza-cheese.svg", 640),
            (store_craft, "Pizza Gà Nướng Teriyaki", "Ức gà nướng mềm xốt teriyaki Nhật, nấm đông cô và hành boa-rô, vị ngọt dịu không cay", FulfillmentType.INSTANT, 185_000, None, True, "/images/pizza-margherita.svg", 630),
            (store_craft, "Pizza Nấm Truffle Đen Thượng Hạng", "Kem nấm truffle đen thơm ngào ngạt, phô mai parmesan và nấm rừng", FulfillmentType.INSTANT, 265_000, None, True, "/images/pizza-cheese.svg", 620),
            (store_craft, "Pizza Thịt Nguội & Dứa Hawaii", "Thịt nguội hun khói kết hợp dứa chín ngọt chua nhẹ, trẻ em yêu thích", FulfillmentType.INSTANT, 170_000, None, True, "/images/pizza-pepperoni.svg", 620),
            (store_craft, "Hộp DIY Tự Làm Pizza Gia Đình (2 bánh)", "Gồm 2 đế bánh tươi, xốt cà chua, phô mai mozzarella bào và xúc xích cắt lát", FulfillmentType.STANDARD, 199_000, 20, False, "/images/diy-kit.svg", 1500),
            (store_craft, "Phô Mai Mozzarella Bào Sợi 500g", "Phô mai kéo sợi nhập khẩu New Zealand chuyên dụng nướng pizza", FulfillmentType.STANDARD, 135_000, 35, False, "/images/diy-kit.svg", 550),
            (store_craft, "Bột Mì Ý Caputo Tipo 00 1kg", "Bột mì chuyên làm đế bánh pizza thủ công dẻo mịn", FulfillmentType.STANDARD, 79_000, 50, False, "/images/dough-pack.svg", 1100),
            # Store 3: Rome Artisan
            (store_rome, "Pizza 4 Loại Phô Mai Mật Ong", "Mozzarella, Cheddar, Parmesan, Gorgonzola rưới mật ong rừng, béo ngậy không cay cho bé", FulfillmentType.INSTANT, 189_000, None, True, "/images/pizza-cheese.svg", 610),
            (store_rome, "Pizza Thịt Xông Khói Kem Trứng Carbonara", "Xốt kem béo mịn, thịt ba chỉ xông khói và phô mai parmesan, không cay", FulfillmentType.INSTANT, 199_000, None, True, "/images/pizza-cheese.svg", 640),
            (store_rome, "Pizza Rau Củ Địa Trung Hải (Chay)", "Ớt chuông, bí ngòi, ô liu đen, nấm mỡ và xốt cà chua thảo mộc", FulfillmentType.INSTANT, 160_000, None, True, "/images/pizza-margherita.svg", 580),
            (store_rome, "Pizza Bò Cay Tiêu Đen", "Thịt bò thăn áp chảo xốt tiêu đen cay ấm và hành tây caramel", FulfillmentType.INSTANT, 225_000, None, True, "/images/pizza-seafood.svg", 660),
            (store_rome, "Hũ Xốt Pesto Húng Quế Tươi 200g", "Xốt pesto xay mới mỗi ngày từ lá húng quế, hạt thông và dầu ô liu", FulfillmentType.STANDARD, 110_000, 18, False, "/images/sauce-jar.svg", 380),
            (store_rome, "Lá Oregano & Thảo Mộc Ý Khô 50g", "Gia vị thảo mộc chuẩn Ý rắc lên pizza nóng thơm nức mũi", FulfillmentType.STANDARD, 45_000, 60, False, "/images/sauce-jar.svg", 120),
            (store_rome, "Combo Nguyên Liệu Pizza Phô Mai Cho Bé", "Set DIY mini gồm đế bánh mềm, xốt cà chua ngọt không cay và phô mai tươi", FulfillmentType.STANDARD, 149_000, 25, False, "/images/diy-kit.svg", 1100),
        ]

        products_by_name: dict[str, Product] = {}
        for s, pname, pdesc, ftype, price, stock, half_ok, img_url, weight_g in catalog_specs:
            products_by_name[pname] = _get_or_create_product(
                session,
                store=s,
                name=pname,
                description=pdesc,
                fulfillment_type=ftype,
                base_price=price,
                stock_quantity=stock,
                is_half_eligible=half_ok,
                image_url=img_url,
                weight_grams=weight_g,
                reindex=reindex,
            )

        # 4. Vouchers (Platform & Store)
        _get_or_create_voucher(
            session,
            code="UNOPIZZA30K",
            scope=VoucherScope.PLATFORM,
            discount_type=DiscountType.FIXED,
            discount_value=30_000,
            min_order_amount=150_000,
            max_discount=None,
            usage_limit=500,
        )
        _get_or_create_voucher(
            session,
            code="UNOFREESHIP",
            scope=VoucherScope.PLATFORM,
            discount_type=DiscountType.FREESHIP,
            discount_value=25_000,
            min_order_amount=100_000,
            max_discount=25_000,
            usage_limit=500,
        )
        _get_or_create_voucher(
            session,
            code="NAPOLI15",
            scope=VoucherScope.STORE,
            store_id=store_napoli.id,
            discount_type=DiscountType.PERCENT,
            discount_value=15,
            min_order_amount=150_000,
            max_discount=40_000,
            usage_limit=200,
        )
        _get_or_create_voucher(
            session,
            code="CRAFT20K",
            scope=VoucherScope.STORE,
            store_id=store_craft.id,
            discount_type=DiscountType.FIXED,
            discount_value=20_000,
            min_order_amount=120_000,
            max_discount=None,
            usage_limit=200,
        )

        # 5. Seed sample orders (only once if customer has no orders yet)
        existing_orders = session.exec(
            select(Order).where(Order.customer_id == customer.id)
        ).first()
        if not existing_orders:
            addr = {
                "recipient_name": "Nguyễn Minh Anh",
                "phone": "0908889999",
                "address_line": "120 Nguyễn Huệ",
                "district": "Quận 1",
                "city": "TP.HCM",
            }
            # Sample 1: Completed INSTANT Half-and-Half pizza order + Review
            p_marg = products_by_name["Pizza Margherita Phô Mai Tươi"]
            p_pepp = products_by_name["Pizza Pepperoni Cổ Điển"]
            marg_groups = session.exec(
                select(ModifierGroup).where(ModifierGroup.product_id == p_marg.id)
            ).all()
            req_mod_ids = []
            for g in marg_groups:
                if g.is_required:
                    first_mod = session.exec(
                        select(Modifier).where(Modifier.group_id == g.id)
                    ).first()
                    if first_mod:
                        req_mod_ids.append(first_mod.id)

            add_item_to_cart(
                session,
                customer.id,
                CartItemAdd(
                    product_id=p_marg.id,
                    second_half_product_id=p_pepp.id,
                    quantity=1,
                    selected_modifier_ids=req_mod_ids,
                ),
            )
            order_instant = execute_checkout(
                session,
                customer,
                CheckoutRequest(
                    fulfillment_type=FulfillmentType.INSTANT,
                    payment_method=PaymentMethod.MOCK,
                    shipping_address=addr,
                    store_voucher_codes={str(store_napoli.id): "NAPOLI15"},
                ),
            )
            order_instant.payment_status = PaymentStatus.PAID
            session.add(order_instant)
            session.commit()

            so_instant = session.exec(
                select(SubOrder).where(SubOrder.order_id == order_instant.id)
            ).one()
            for target in (OrderStatus.PREPARING, OrderStatus.DELIVERING, OrderStatus.COMPLETED):
                transition_sub_order_status(session, so_instant, target, m1)

            session.add(
                Review(
                    sub_order_id=so_instant.id,
                    store_id=store_napoli.id,
                    customer_id=customer.id,
                    rating=5,
                    comment="Bánh Half-and-Half nóng giòn, phô mai thơm béo xuất sắc!",
                )
            )
            session.commit()

            # Sample 2: Multi-store STANDARD order (split into 2 sub-orders)
            p_sauce = products_by_name["Chai Xốt Cà Chua San Marzano 350ml"]
            p_diy = products_by_name["Hộp DIY Tự Làm Pizza Gia Đình (2 bánh)"]
            add_item_to_cart(session, customer.id, CartItemAdd(product_id=p_sauce.id, quantity=1))
            add_item_to_cart(session, customer.id, CartItemAdd(product_id=p_diy.id, quantity=1))
            order_std = execute_checkout(
                session,
                customer,
                CheckoutRequest(
                    fulfillment_type=FulfillmentType.STANDARD,
                    payment_method=PaymentMethod.VNPAY,
                    shipping_address=addr,
                    platform_voucher_code="UNOPIZZA30K",
                ),
            )
            order_std.payment_status = PaymentStatus.PAID
            session.add(order_std)
            session.commit()

        # 6. Ensure completed INSTANT sample sub-order has a sample 3PL AhaMove Shipment
        completed_instant_so = session.exec(
            select(SubOrder)
            .join(Order, col(SubOrder.order_id) == col(Order.id))
            .where(
                Order.customer_id == customer.id,
                Order.fulfillment_type == FulfillmentType.INSTANT,
                SubOrder.status == OrderStatus.COMPLETED,
            )
        ).first()
        if completed_instant_so is not None:
            has_ship = session.exec(
                select(Shipment).where(Shipment.sub_order_id == completed_instant_so.id)
            ).first()
            if not has_ship:
                demo_code = "AHA-DEMO2026"
                code_taken = session.exec(
                    select(Shipment).where(Shipment.tracking_code == demo_code)
                ).first()
                if not code_taken:
                    session.add(
                        Shipment(
                            sub_order_id=completed_instant_so.id,
                            carrier=ShippingCarrier.AHAMOVE,
                            service_code="SGN-BIKE",
                            tracking_code=demo_code,
                            carrier_order_id="AHMDEMO2026",
                            carrier_status=CarrierStatus.DELIVERED,
                            shipping_fee=completed_instant_so.shipping_fee or 18_000,
                            eta_minutes=22,
                            driver_name="Nguyễn Văn Tài (AhaMove)",
                            driver_phone="0909 456 789",
                            tracking_url=f"https://track.ahamove.com/{demo_code}",
                            is_mock=True,
                            raw_response={"simulator": "seed_demo", "status": "DELIVERED"},
                        )
                    )
                    session.commit()

        logger.info("Unopizza demo data seeded successfully (reindex=%s).", reindex)


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed Unopizza demo data")
    parser.add_argument(
        "--reindex",
        action="store_true",
        help="Recompute 768-dim embeddings for all seeded products",
    )
    args = parser.parse_args()
    seed_demo_data(reindex=args.reindex)


if __name__ == "__main__":
    main()
