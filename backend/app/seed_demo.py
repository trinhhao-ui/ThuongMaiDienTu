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
from app.core.config import settings
from app.core.db import engine, init_db
from app.models.bom import ProductRecipe
from app.models.cart import CartItemAdd
from app.models.catalog import (
    FulfillmentType,
    Modifier,
    ModifierGroup,
    Product,
    ProductCategory,
)
from app.models.enterprise import (
    Driver,
    FlashSale,
    Ingredient,
    MarketingCampaign,
    ProductVideo,
)
from app.models.ingredient import (
    Ingredient as BuilderIngredient,
)
from app.models.ingredient import (
    IngredientCategory,
)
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
from app.seed_catalog_data import DEMO_CATALOG_SPECS
from app.services.cart_service import add_item_to_cart
from app.services.checkout_service import execute_checkout
from app.services.embedding_service import (
    build_product_embedding_text,
    embed_text_with_provider,
)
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
    phone: str,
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
        if not existing.phone:
            existing.phone = phone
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
        phone=phone,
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


PIZZA_CATEGORIES = {
    ProductCategory.PIZZA_SEAFOOD.value,
    ProductCategory.PIZZA_BEEF.value,
    ProductCategory.PIZZA_SAUSAGE.value,
    ProductCategory.PIZZA_CHICKEN.value,
    ProductCategory.PIZZA_CHEESE.value,
    ProductCategory.PIZZA_VEGGIE.value,
    ProductCategory.PIZZA_SPECIAL.value,
}


def _ensure_pizza_modifiers(session: Session, product: Product) -> None:
    if product.category not in PIZZA_CATEGORIES:
        return
    if session.exec(select(ModifierGroup).where(ModifierGroup.product_id == product.id)).first():
        return
    size_group = ModifierGroup(
        product_id=product.id, name="Kích cỡ bánh (Size)", is_required=True, min_select=1, max_select=1
    )
    crust_group = ModifierGroup(
        product_id=product.id, name="Loại đế bánh", is_required=True, min_select=1, max_select=1
    )
    topping_group = ModifierGroup(
        product_id=product.id, name="Topping tùy chọn", is_required=False, min_select=0, max_select=6
    )
    session.add_all([size_group, crust_group, topping_group])
    session.flush()
    session.add_all(
        [
            Modifier(group_id=size_group.id, name="Size S (20cm · 6 miếng)", price_delta=0),
            Modifier(group_id=size_group.id, name="Size M (26cm · 8 miếng)", price_delta=45_000),
            Modifier(group_id=size_group.id, name="Size L (32cm · 10 miếng)", price_delta=90_000),
            Modifier(group_id=crust_group.id, name="Đế mỏng giòn Ý", price_delta=0),
            Modifier(group_id=crust_group.id, name="Đế dày truyền thống", price_delta=15_000),
            Modifier(group_id=crust_group.id, name="Đế viền phô mai Mozzarella", price_delta=35_000),
            Modifier(group_id=crust_group.id, name="Đế viền xúc xích phô mai", price_delta=45_000),
            Modifier(group_id=topping_group.id, name="Thêm phô mai Mozzarella", price_delta=25_000),
            Modifier(group_id=topping_group.id, name="Thêm xúc xích Pepperoni", price_delta=30_000),
            Modifier(group_id=topping_group.id, name="Thêm xúc xích Đức", price_delta=28_000),
            Modifier(group_id=topping_group.id, name="Thêm nấm tươi", price_delta=18_000),
            Modifier(group_id=topping_group.id, name="Thêm ớt chuông", price_delta=15_000),
            Modifier(group_id=topping_group.id, name="Thêm hành tây tím", price_delta=12_000),
            Modifier(group_id=topping_group.id, name="Thêm tôm sú tươi", price_delta=40_000),
            Modifier(group_id=topping_group.id, name="Thêm ô liu đen", price_delta=15_000),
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
    category: str = ProductCategory.PIZZA_SPECIAL.value,
    compare_at_price: int | None = None,
    is_featured: bool = False,
    is_new: bool = False,
    is_combo: bool = False,
    sold_count: int = 0,
    reindex: bool = False,
) -> Product:
    existing = session.exec(
        select(Product).where(Product.store_id == store.id, Product.name == name)
    ).first()
    if existing:
        changed = False
        if image_url and existing.image_url != image_url:
            existing.image_url = image_url
            changed = True
        if existing.description != description:
            existing.description = description
            changed = True
        if existing.weight_grams != weight_grams:
            existing.weight_grams = weight_grams
            changed = True
        if existing.category != category:
            existing.category = category
            changed = True
        if existing.compare_at_price != compare_at_price:
            existing.compare_at_price = compare_at_price
            changed = True
        if existing.is_featured != is_featured:
            existing.is_featured = is_featured
            changed = True
        if existing.is_new != is_new:
            existing.is_new = is_new
            changed = True
        if existing.is_combo != is_combo:
            existing.is_combo = is_combo
            changed = True
        if existing.sold_count < sold_count:
            existing.sold_count = sold_count
            changed = True
        if reindex or existing.embedding is None or existing.embedding_provider is None:
            vec, provider = embed_text_with_provider(
                build_product_embedding_text(existing, store.name), "RETRIEVAL_DOCUMENT"
            )
            existing.embedding = vec
            existing.embedding_provider = provider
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
        category=category,
        fulfillment_type=fulfillment_type,
        base_price=base_price,
        compare_at_price=compare_at_price,
        stock_quantity=stock_quantity,
        weight_grams=weight_grams,
        is_half_eligible=is_half_eligible,
        is_featured=is_featured,
        is_new=is_new,
        is_combo=is_combo,
        sold_count=sold_count,
        is_active=True,
    )
    vec, provider = embed_text_with_provider(
        build_product_embedding_text(prod, store.name), "RETRIEVAL_DOCUMENT"
    )
    prod.embedding = vec
    prod.embedding_provider = provider
    session.add(prod)
    session.commit()
    session.refresh(prod)
    if fulfillment_type == FulfillmentType.INSTANT and is_half_eligible:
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


def _seed_sample_orders(
    session: Session,
    customer: User,
    m1: User,
    store_napoli: Store,
    products_by_name: dict[str, Product],
) -> None:
    if not session.exec(select(Order).where(Order.customer_id == customer.id)).first():
        addr = {
            "recipient_name": "Nguyễn Minh Anh",
            "phone": "0908889999",
            "address_line": "120 Nguyễn Huệ",
            "district": "Quận 1",
            "city": "TP.HCM",
        }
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
                store_id=store_napoli.id,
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
                payment_method=PaymentMethod.COD,
                store_id=store_napoli.id,
                shipping_address=addr,
                store_voucher_codes={str(store_napoli.id): "NAPOLI15"},
            ),
        )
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

        p_sauce = products_by_name["Chai Xốt Cà Chua San Marzano 350ml"]
        p_diy = products_by_name["Hộp DIY Tự Làm Pizza Gia Đình (2 bánh)"]
        add_item_to_cart(
            session,
            customer.id,
            CartItemAdd(product_id=p_sauce.id, store_id=store_napoli.id, quantity=1),
        )
        add_item_to_cart(
            session,
            customer.id,
            CartItemAdd(product_id=p_diy.id, store_id=store_napoli.id, quantity=1),
        )
        order_std = execute_checkout(
            session,
            customer,
            CheckoutRequest(
                fulfillment_type=FulfillmentType.STANDARD,
                payment_method=PaymentMethod.VNPAY,
                store_id=store_napoli.id,
                shipping_address=addr,
                platform_voucher_code="UNOPIZZA30K",
            ),
        )
        order_std.payment_status = PaymentStatus.PAID
        session.add(order_std)
        session.commit()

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
            if not session.exec(
                select(Shipment).where(Shipment.tracking_code == demo_code)
            ).first():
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


def seed_demo_data(*, reindex: bool = False) -> None:
    with Session(engine) as session:
        init_db(session)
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
            session, email="napoli@unopizza.vn", password="Password123!",
            full_name="Chef Marco (Quản lý Chi nhánh Q1)", role=UserRole.STORE_MANAGER, phone="0901110001",
        )
        m2 = _get_or_create_user(
            session, email="saigoncraft@unopizza.vn", password="Password123!",
            full_name="Chef Minh (Quản lý Chi nhánh Q3)", role=UserRole.STORE_MANAGER, phone="0901110002",
        )
        m3 = _get_or_create_user(
            session, email="romeartisan@unopizza.vn", password="Password123!",
            full_name="Chef Linh (Quản lý Chi nhánh Thủ Đức)", role=UserRole.STORE_MANAGER, phone="0901110003",
        )
        staff_default = _get_or_create_user(
            session,
            email="staff@unopizza.vn",
            password="Password123!",
            full_name="Trần Quốc Bảo (Nhân viên Chi nhánh Q1)",
            role=UserRole.STAFF,
            phone="0900000002",
        )
        mgr_default = _get_or_create_user(
            session,
            email="manager@unopizza.vn",
            password="Password123!",
            full_name="Phạm Đức Huy (Quản lý Chi nhánh)",
            role=UserRole.STORE_MANAGER,
            phone="0900000004",
        )
        customer = _get_or_create_user(
            session, email="customer@unopizza.vn", password="Password123!",
            full_name="Nguyễn Minh Anh", role=UserRole.CUSTOMER, phone="0908889999",
        )

        if not session.exec(select(UserAddress).where(UserAddress.user_id == customer.id)).first():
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

        store_napoli = _get_or_create_store(
            session, owner=m1, name="UnoPizza Pasteur (Quận 1)",
            description="Chi nhánh Flagship nướng củi chuẩn Ý Napoli & nguyên liệu nhập khẩu trực tiếp",
            address="88 Pasteur, Bến Nghé", district="Quận 1", district_code="Q1",
            phone="0901110001", cover_image_url="/images/store-napoli.svg",
            open_time=time(0, 0), close_time=time(23, 59, 59), commission_rate=0.0,
        )
        store_craft = _get_or_create_store(
            session, owner=m2, name="UnoPizza Võ Văn Tần (Quận 3)",
            description="Chi nhánh trung tâm Quận 3 — Pizza thủ công vị Việt - Ý & Bộ DIY tự nướng tại nhà",
            address="45 Võ Văn Tần", district="Quận 3", district_code="Q3",
            phone="0901110002", cover_image_url="/images/store-saigon.svg",
            open_time=time(0, 0), close_time=time(23, 59, 59), commission_rate=0.0,
        )
        store_rome = _get_or_create_store(
            session, owner=m3, name="UnoPizza Thảo Điền (Thủ Đức)",
            description="Chi nhánh TP. Thủ Đức — không gian tiệc gia đình & giao nóng siêu tốc",
            address="12 Thảo Điền", district="TP. Thủ Đức", district_code="TD",
            phone="0901110003", cover_image_url="/images/store-rome.svg",
            open_time=time(0, 0), close_time=time(23, 59, 59), commission_rate=0.0,
        )

        # Ensure real HCMC branch coordinates and STORE_MANAGER managed_store_id bindings
        for st, lat, lng in (
            (store_napoli, 10.7824169, 106.6944401),
            (store_craft, 10.7758788, 106.6893957),
            (store_rome, 10.8029885, 106.7274172),
        ):
            if st.latitude is None or st.longitude is None:
                st.latitude = lat
                st.longitude = lng
                session.add(st)
        for mgr_user, st in (
            (m1, store_napoli),
            (m2, store_craft),
            (m3, store_rome),
            (mgr_default, store_napoli),
            (staff_default, store_napoli),
        ):
            if mgr_user.managed_store_id is None:
                mgr_user.managed_store_id = st.id
                session.add(mgr_user)
        session.commit()

        stores_by_key = {"napoli": store_napoli, "craft": store_craft, "rome": store_rome}
        products_by_name: dict[str, Product] = {}
        for spec in DEMO_CATALOG_SPECS:
            products_by_name[spec.name] = _get_or_create_product(
                session,
                store=stores_by_key[spec.store_key],
                name=spec.name,
                description=spec.description,
                fulfillment_type=spec.fulfillment_type,
                base_price=spec.base_price,
                stock_quantity=spec.stock_quantity,
                is_half_eligible=spec.is_half_eligible,
                image_url=spec.image_url,
                weight_grams=spec.weight_grams,
                category=spec.category.value,
                compare_at_price=spec.compare_at_price,
                is_featured=spec.is_featured,
                is_new=spec.is_new,
                is_combo=spec.is_combo,
                sold_count=spec.sold_count,
                reindex=reindex,
            )

        _get_or_create_product(
            session,
            store=store_napoli,
            name="Pizza Tự Tạo UnoPizza",
            description="Pizza thủ công tự chọn đế, sốt, phô mai và topping theo sở thích tại UnoPizza Builder.",
            fulfillment_type=FulfillmentType.INSTANT,
            base_price=89_000,
            stock_quantity=None,
            is_half_eligible=False,
            image_url="/images/hero-pizza.jpg",
            weight_grams=550,
            reindex=reindex,
        )

        _seed_pizza_builder_ingredients(session)

        _get_or_create_voucher(
            session, code="UNOPIZZA30", scope=VoucherScope.PLATFORM,
            discount_type=DiscountType.PERCENT, discount_value=30,
            min_order_amount=100_000, max_discount=100_000, usage_limit=1000,
        )
        _get_or_create_voucher(
            session, code="UNOPIZZA30K", scope=VoucherScope.PLATFORM,
            discount_type=DiscountType.FIXED, discount_value=30_000,
            min_order_amount=150_000, max_discount=None, usage_limit=500,
        )
        _get_or_create_voucher(
            session, code="PIZZA2GIAM50", scope=VoucherScope.PLATFORM,
            discount_type=DiscountType.PERCENT, discount_value=25,
            min_order_amount=300_000, max_discount=100_000, usage_limit=300,
        )
        _get_or_create_voucher(
            session, code="UNOPIZZA20", scope=VoucherScope.PLATFORM,
            discount_type=DiscountType.PERCENT, discount_value=20,
            min_order_amount=200_000, max_discount=60_000, usage_limit=400,
        )
        _get_or_create_voucher(
            session, code="UNOFREESHIP", scope=VoucherScope.PLATFORM,
            discount_type=DiscountType.FREESHIP, discount_value=25_000,
            min_order_amount=100_000, max_discount=25_000, usage_limit=500,
        )
        _get_or_create_voucher(
            session, code="NAPOLI15", scope=VoucherScope.STORE, store_id=store_napoli.id,
            discount_type=DiscountType.PERCENT, discount_value=15,
            min_order_amount=150_000, max_discount=40_000, usage_limit=200,
        )
        _get_or_create_voucher(
            session, code="CRAFT20K", scope=VoucherScope.STORE, store_id=store_craft.id,
            discount_type=DiscountType.FIXED, discount_value=20_000,
            min_order_amount=120_000, max_discount=None, usage_limit=200,
        )
        if not session.exec(select(Voucher).where(Voucher.code == "NEWUSER50K")).first():
            now_v = datetime.now(UTC)
            session.add(
                Voucher(
                    code="NEWUSER50K",
                    scope=VoucherScope.PLATFORM,
                    discount_type=DiscountType.FIXED,
                    discount_value=50_000,
                    min_order_amount=150_000,
                    usage_limit=500,
                    max_uses_per_user=1,
                    first_order_only=True,
                    valid_from=now_v - timedelta(days=1),
                    valid_to=now_v + timedelta(days=180),
                    is_active=True,
                )
            )
            session.commit()

        # Seed Marketing Campaigns, Flash Sales, Short Videos, Kitchen Ingredients & Drivers
        now_e = datetime.now(UTC)
        p_pep = products_by_name["Pizza Pepperoni Cổ Điển"]
        p_sea = products_by_name["Pizza Hải Sản Xốt Pesto"]
        p_mar = products_by_name["Pizza Margherita Phô Mai Tươi"]
        p_chk = products_by_name["Cánh Gà Nướng Xốt BBQ Mật Ong (6 Miếng)"]
        p_com = products_by_name["Combo Gia Đình 4 Người Siêu No"]

        if not session.exec(select(MarketingCampaign)).first():
            session.add_all(
                [
                    MarketingCampaign(
                        name="Chiến dịch Cuối tuần Siêu Hời",
                        title="Mua 2 Pizza Giảm 50% Bánh Thứ 2 — Giao Nóng 25 Phút",
                        subtitle="Áp dụng mã PIZZA2GIAM50 cho đơn từ 300.000đ. Đế bánh ủ lạnh 48 giờ, phô mai Mozzarella kéo sợi!",
                        badge_text="ƯU ĐÃI CUỐI TUẦN",
                        banner_image_url="https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1600&q=80",
                        link_url="/promotions",
                        placement="HERO",
                        product_id=p_pep.id,
                        budget_vnd=15_000_000,
                        starts_at=now_e - timedelta(days=2),
                        ends_at=now_e + timedelta(days=60),
                    ),
                    MarketingCampaign(
                        name="Chào Khách Hàng Mới",
                        title="Tặng Ngay 50.000đ Cho Đơn Hàng Đầu Tiên",
                        subtitle="Nhập mã NEWUSER50K khi thanh toán. Hệ thống tự động kiểm tra điều kiện khách mới.",
                        badge_text="KHÁCH HÀNG MỚI",
                        banner_image_url="https://images.unsplash.com/photo-1628840042765-356cda07504e?auto=format&fit=crop&w=1600&q=80",
                        link_url="/menu",
                        placement="HERO",
                        product_id=p_mar.id,
                        budget_vnd=10_000_000,
                        starts_at=now_e - timedelta(days=2),
                        ends_at=now_e + timedelta(days=90),
                    ),
                    MarketingCampaign(
                        name="Combo Gia Đình 4 Người",
                        title="Combo Gia Đình Siêu No — Tiết Kiệm Đến 111.000đ",
                        subtitle="2 Pizza Size M + 1 Mì Ý Bò Bằm + 4 Cánh Gà BBQ + 1 Coca 1.5L chỉ 469.000đ.",
                        badge_text="COMBO HOT",
                        banner_image_url="https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?auto=format&fit=crop&w=1600&q=80",
                        link_url=f"/products/{p_com.id}",
                        placement="HERO",
                        product_id=p_com.id,
                        budget_vnd=8_000_000,
                        is_sponsored=True,
                        starts_at=now_e - timedelta(days=1),
                        ends_at=now_e + timedelta(days=60),
                    ),
                ]
            )
            session.commit()

        if not session.exec(select(FlashSale)).first():
            session.add_all(
                [
                    FlashSale(
                        title="Flash Sale Giờ Vàng — Pepperoni Cổ Điển",
                        product_id=p_pep.id,
                        flash_price=149_000,
                        stock_limit=30,
                        sold_count=18,
                        allow_voucher_stack=False,
                        starts_at=now_e - timedelta(hours=1),
                        ends_at=now_e + timedelta(hours=6),
                    ),
                    FlashSale(
                        title="Flash Sale — Hải Sản Xốt Pesto",
                        product_id=p_sea.id,
                        flash_price=189_000,
                        stock_limit=20,
                        sold_count=11,
                        allow_voucher_stack=False,
                        starts_at=now_e - timedelta(hours=1),
                        ends_at=now_e + timedelta(hours=6),
                    ),
                    FlashSale(
                        title="Flash Sale — Margherita Phô Mai Tươi",
                        product_id=p_mar.id,
                        flash_price=125_000,
                        stock_limit=40,
                        sold_count=26,
                        allow_voucher_stack=True,
                        starts_at=now_e - timedelta(hours=1),
                        ends_at=now_e + timedelta(hours=6),
                    ),
                    FlashSale(
                        title="Flash Sale — Cánh Gà Nướng BBQ 6 Miếng",
                        product_id=p_chk.id,
                        flash_price=85_000,
                        stock_limit=25,
                        sold_count=19,
                        allow_voucher_stack=True,
                        starts_at=now_e - timedelta(hours=1),
                        ends_at=now_e + timedelta(hours=6),
                    ),
                ]
            )
            session.commit()

        if not session.exec(select(ProductVideo)).first():
            session.add_all(
                [
                    ProductVideo(
                        title="Kéo phô mai Mozzarella nóng hổi từ lò củi 400°C",
                        caption="Bột ủ lạnh 48 giờ, viền bánh giòn rụm bên ngoài, phô mai kéo sợi béo thơm.",
                        video_url="/uploads/hero/unopizza-hero.mp4",
                        thumbnail_url="https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=600&q=80",
                        product_id=p_mar.id,
                        category="CHEESE_PULL",
                        view_count=1420,
                    ),
                    ProductVideo(
                        title="Cận cảnh nướng Pizza Pepperoni viền cháy cạnh",
                        caption="Từng lát Pepperoni Ý uốn mép giòn rụm cùng xốt cà chua San Marzano.",
                        video_url="/uploads/hero/unopizza-trio.mp4",
                        thumbnail_url="https://images.unsplash.com/photo-1628840042765-356cda07504e?auto=format&fit=crop&w=600&q=80",
                        product_id=p_pep.id,
                        category="BAKING",
                        view_count=2180,
                    ),
                    ProductVideo(
                        title="Xốt Pesto húng quế tươi & Tôm sú tuyển chọn",
                        caption="Hải sản tươi mỗi sáng kết hợp xốt Pesto xay thủ công thơm lừng.",
                        video_url="/uploads/hero/unopizza-hero.mp4",
                        thumbnail_url="https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=600&q=80",
                        product_id=p_sea.id,
                        category="INGREDIENTS",
                        view_count=980,
                    ),
                    ProductVideo(
                        title="Đập hộp Combo Gia Đình 4 Người Siêu No",
                        caption="Tiết kiệm ngay 111.000đ cho bữa tiệc cuối tuần trọn vẹn.",
                        video_url="/uploads/hero/unopizza-trio.mp4",
                        thumbnail_url="https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?auto=format&fit=crop&w=600&q=80",
                        product_id=p_com.id,
                        category="COMBO",
                        view_count=1650,
                    ),
                ]
            )
            session.commit()

        # Seed kitchen ingredients for ALL 3 branches so BOM deduction is branch-accurate
        base_ingredients_specs = [
            ("Bột mì Ý Caputo Tipo 00", "DOUGH", "kg", 42.0, 15.0, 65_000),
            ("Phô mai Mozzarella tươi", "CHEESE", "kg", 18.5, 10.0, 210_000),
            ("Xốt cà chua San Marzano", "SAUCE", "lít", 24.0, 8.0, 95_000),
            ("Xúc xích Pepperoni Ý", "MEAT", "kg", 9.5, 5.0, 340_000),
            ("Thịt nguội hun khói", "MEAT", "kg", 7.0, 4.0, 260_000),
            ("Tôm sú & Mực tươi", "SEAFOOD", "kg", 6.5, 3.0, 390_000),
            ("Nấm mỡ & Nấm đông cô tươi", "VEGGIE", "kg", 5.8, 3.0, 120_000),
            ("Ớt chuông & Hành tây tím", "VEGGIE", "kg", 11.0, 4.0, 55_000),
            ("Coca-Cola lon 320ml", "DRINK", "lon", 120.0, 30.0, 8_500),
            ("Hộp giấy Pizza giữ nhiệt (26/32cm)", "PACKAGING", "hộp", 280.0, 80.0, 4_500),
        ]
        for branch_store in (store_napoli, store_craft, store_rome):
            existing_names = {
                ing.name
                for ing in session.exec(
                    select(Ingredient).where(Ingredient.store_id == branch_store.id)
                ).all()
            }
            for ing_name, cat, unit, qty, min_th, cost in base_ingredients_specs:
                if ing_name not in existing_names:
                    session.add(
                        Ingredient(
                            store_id=branch_store.id,
                            name=ing_name,
                            category=cat,
                            unit=unit,
                            stock_qty=qty,
                            min_threshold=min_th,
                            cost_per_unit=cost,
                        )
                    )
        session.commit()

        # Seed standard BOM ProductRecipes so PREPARING automatically deducts branch stock
        if not session.exec(select(ProductRecipe)).first():
            q1_ings = {
                ing.name: ing
                for ing in session.exec(
                    select(Ingredient).where(Ingredient.store_id == store_napoli.id)
                ).all()
            }
            dough = q1_ings.get("Bột mì Ý Caputo Tipo 00")
            cheese = q1_ings.get("Phô mai Mozzarella tươi")
            sauce = q1_ings.get("Xốt cà chua San Marzano")
            pepperoni = q1_ings.get("Xúc xích Pepperoni Ý")
            seafood = q1_ings.get("Tôm sú & Mực tươi")
            box = q1_ings.get("Hộp giấy Pizza giữ nhiệt (26/32cm)")
            bom_rows: list[ProductRecipe] = []
            for p_item in products_by_name.values():
                if p_item.fulfillment_type != FulfillmentType.INSTANT:
                    continue
                if str(p_item.category).startswith("PIZZA"):
                    if dough:
                        bom_rows.append(ProductRecipe(product_id=p_item.id, ingredient_id=dough.id, qty_per_unit=0.25))
                    if cheese:
                        bom_rows.append(ProductRecipe(product_id=p_item.id, ingredient_id=cheese.id, qty_per_unit=0.15))
                    if sauce:
                        bom_rows.append(ProductRecipe(product_id=p_item.id, ingredient_id=sauce.id, qty_per_unit=0.10))
                    if box:
                        bom_rows.append(ProductRecipe(product_id=p_item.id, ingredient_id=box.id, qty_per_unit=1.0))
                    if "pepperoni" in p_item.name.lower() and pepperoni:
                        bom_rows.append(ProductRecipe(product_id=p_item.id, ingredient_id=pepperoni.id, qty_per_unit=0.08))
                    if ("hải sản" in p_item.name.lower() or "tôm" in p_item.name.lower()) and seafood:
                        bom_rows.append(ProductRecipe(product_id=p_item.id, ingredient_id=seafood.id, qty_per_unit=0.12))
            if bom_rows:
                session.add_all(bom_rows)
                session.commit()

        if not session.exec(select(Driver)).first():
            session.add_all(
                [
                    Driver(store_id=store_napoli.id, full_name="Nguyễn Minh Tuấn", phone="0909111222", vehicle_plate="59X1-889.12", status="AVAILABLE", completed_deliveries=48),
                    Driver(store_id=store_craft.id, full_name="Lê Hoàng Phúc", phone="0909333444", vehicle_plate="59C2-456.78", status="AVAILABLE", completed_deliveries=35),
                    Driver(store_id=store_rome.id, full_name="Phạm Gia Huy", phone="0909555666", vehicle_plate="59D1-102.99", status="OFFLINE", completed_deliveries=22),
                ]
            )
            session.commit()

        prev_mock_ship = settings.ENABLE_MOCK_SHIPPING
        try:
            if settings.FASTAPI_ENV == "development":
                settings.ENABLE_MOCK_SHIPPING = True
            _seed_sample_orders(session, customer, m1, store_napoli, products_by_name)
        finally:
            settings.ENABLE_MOCK_SHIPPING = prev_mock_ship
        _seed_pizza_builder_ingredients(session)
        logger.info("Unopizza demo data seeded successfully (reindex=%s).", reindex)


def _seed_pizza_builder_ingredients(session: Session) -> None:
    specs: list[tuple[str, IngredientCategory, int, str, str, str, int]] = [
        # Step 1: Đế bánh (CRUST)
        ("Thin Crust (Đế mỏng giòn)", IngredientCategory.CRUST, 0, "thin_crust", "#E8C99B", "Đế mỏng kiểu Roma giòn rụm, nướng lửa 450°C", 1),
        ("Original Crust (Đế truyền thống)", IngredientCategory.CRUST, 10_000, "original_crust", "#DFB780", "Đế thủ công ủ lạnh 48 giờ, viền phồng xốp kiểu Napoli", 2),
        ("Thick Crust (Đế dày mềm)", IngredientCategory.CRUST, 15_000, "thick_crust", "#D6A86C", "Đế dày mềm xốp kiểu Pan, thơm bơ tỏi", 3),
        ("Cheese Burst (Đế viền phô mai)", IngredientCategory.CRUST, 35_000, "cheese_burst", "#F2C14E", "Viền bánh nhồi phô mai Mozzarella kéo sợi béo ngậy", 4),
        # Step 2: Sốt (SAUCE)
        ("Tomato Sauce (Sốt cà chua Ý)", IngredientCategory.SAUCE, 0, "tomato_sauce", "#C83424", "Sốt cà chua San Marzano nghiền tươi cùng lá oregano", 10),
        ("BBQ Sauce (Sốt BBQ khói)", IngredientCategory.SAUCE, 12_000, "bbq_sauce", "#6E2C1B", "Sốt BBQ hun khói đậm đà, hậu ngọt dịu", 11),
        ("Pesto Sauce (Sốt Pesto húng quế)", IngredientCategory.SAUCE, 18_000, "pesto_sauce", "#4E7F34", "Sốt húng quế tươi xay dầu ô liu nguyên chất & hạt thông", 12),
        ("Cream Sauce (Sốt kem tỏi)", IngredientCategory.SAUCE, 15_000, "cream_sauce", "#F5EED8", "Sốt kem tươi béo mịn quyện hương tỏi nướng", 13),
        ("Spicy Sauce (Sốt cay đặc biệt)", IngredientCategory.SAUCE, 12_000, "spicy_sauce", "#B91C1C", "Sốt ớt Calabrian cay nồng kích thích vị giác", 14),
        # Step 3: Phô mai (CHEESE)
        ("Mozzarella (Phô mai Mozzarella)", IngredientCategory.CHEESE, 15_000, "mozzarella", "#FFF5D6", "Phô mai Mozzarella tươi Ý kéo sợi mịn màng", 20),
        ("Cheddar (Phô mai Cheddar)", IngredientCategory.CHEESE, 18_000, "cheddar", "#F5A623", "Phô mai Cheddar ủ vàng óng, đậm vị béo bùi", 21),
        ("Parmesan (Phô mai Parmesan)", IngredientCategory.CHEESE, 22_000, "parmesan", "#F2DFB6", "Phô mai Parmigiano-Reggiano bào lát thơm nức", 22),
        ("Four Cheese (4 loại phô mai)", IngredientCategory.CHEESE, 32_000, "four_cheese", "#F6D57A", "Hòa quyện Mozzarella, Cheddar, Parmesan và Gorgonzola", 23),
        # Step 4a: Topping Thịt (MEAT)
        ("Pepperoni (Xúc xích Pepperoni)", IngredientCategory.MEAT, 28_000, "pepperoni", "#B82925", "Xúc xích Pepperoni Ý cắt lát mỏng, nướng xém cạnh", 30),
        ("Ham (Thịt nguội)", IngredientCategory.MEAT, 25_000, "ham", "#E08B8B", "Thịt nguội hun khói cắt vuông mềm ngọt", 31),
        ("Bacon (Ba chỉ xông khói)", IngredientCategory.MEAT, 28_000, "bacon", "#9E3B2B", "Ba chỉ xông khói giòn thơm mùi gỗ sồi", 32),
        ("Sausage (Xúc xích Ý)", IngredientCategory.MEAT, 26_000, "sausage", "#8F4A32", "Xúc xích Ý tẩm thảo mộc nướng vàng", 33),
        ("Chicken (Gà nướng)", IngredientCategory.MEAT, 26_000, "chicken", "#D9A46B", "Ức gà ướp thảo mộc nướng mềm mọng", 34),
        ("Beef (Thịt bò bằm)", IngredientCategory.MEAT, 32_000, "beef", "#6B3E26", "Thịt bò Úc xào tiêu đen đậm vị", 35),
        ("Seafood (Hải sản tôm mực)", IngredientCategory.MEAT, 38_000, "seafood", "#E87A5D", "Tôm sú tươi và mực khoanh ngọt giòn", 36),
        # Step 4b: Topping Rau củ (VEGGIE)
        ("Mushroom (Nấm mỡ)", IngredientCategory.VEGGIE, 15_000, "mushroom", "#B9A590", "Nấm mỡ tươi thái lát thơm dịu", 40),
        ("Onion (Hành tây tím)", IngredientCategory.VEGGIE, 10_000, "onion", "#8E4A84", "Khoanh hành tây tím giòn ngọt thanh", 41),
        ("Green Bell Pepper (Ớt chuông xanh)", IngredientCategory.VEGGIE, 12_000, "green_bell_pepper", "#3D8B40", "Ớt chuông xanh Đà Lạt giòn tươi", 42),
        ("Red Bell Pepper (Ớt chuông đỏ)", IngredientCategory.VEGGIE, 12_000, "red_bell_pepper", "#D93829", "Ớt chuông đỏ ngọt dịu, giàu sắc màu", 43),
        ("Black Olive (Ô liu đen)", IngredientCategory.VEGGIE, 16_000, "black_olive", "#2D2926", "Ô liu đen Địa Trung Hải cắt khoanh", 44),
        ("Corn (Ngô ngọt)", IngredientCategory.VEGGIE, 10_000, "corn", "#F4C430", "Hạt ngô Mỹ vàng ươm ngọt tự nhiên", 45),
        ("Tomato (Cà chua bi)", IngredientCategory.VEGGIE, 12_000, "tomato", "#E03C31", "Cà chua bi mọng nước cắt đôi", 46),
        ("Fresh Basil (Lá húng quế tươi)", IngredientCategory.VEGGIE, 10_000, "fresh_basil", "#2E7D32", "Lá húng quế Ý thơm mát phủ sau khi nướng", 47),
        ("Pineapple (Dứa tươi)", IngredientCategory.VEGGIE, 12_000, "pineapple", "#F6D04D", "Miếng dứa vàng chua ngọt thanh mát", 48),
    ]
    existing_rows = {
        ing.visual_key: ing for ing in session.exec(select(BuilderIngredient)).all()
    }
    added = 0
    updated = 0
    for name, cat, price, vkey, color, desc, order in specs:
        img_path = f"/images/ingredients/{vkey}.jpg"
        layer_path = f"/images/layers/{vkey}.png"
        existing = existing_rows.get(vkey)
        if existing:
            changed = False
            if existing.name != name:
                existing.name = name
                changed = True
            if not existing.image_url:
                existing.image_url = img_path
                changed = True
            if not existing.layer_image_url:
                existing.layer_image_url = layer_path
                changed = True
            if changed:
                session.add(existing)
                updated += 1
            continue
        session.add(
            BuilderIngredient(
                name=name,
                category=cat,
                price=price,
                visual_key=vkey,
                color_hex=color,
                image_url=img_path,
                layer_image_url=layer_path,
                description=desc,
                is_available=True,
                sort_order=order,
            )
        )
        added += 1
    if added or updated:
        session.commit()
        logger.info(
            "Seeded %d and updated %d Pizza Builder ingredients with real photo URLs.",
            added,
            updated,
        )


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
