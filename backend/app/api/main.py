from fastapi import APIRouter

from app.api.routes import (
    addresses,
    ai_search,
    analytics,
    carts,
    catalog,
    ingredients,
    login,
    orders,
    payments,
    private,
    refunds,
    reviews,
    shipping,
    stores,
    users,
    utils,
    vouchers,
)
from app.core.config import settings

api_router = APIRouter()
api_router.include_router(login.router)
api_router.include_router(users.router)
api_router.include_router(utils.router)
api_router.include_router(addresses.router)
api_router.include_router(stores.router)
api_router.include_router(catalog.router)
api_router.include_router(ingredients.router)
api_router.include_router(carts.router)
api_router.include_router(vouchers.router)
api_router.include_router(orders.router)
api_router.include_router(payments.router)
api_router.include_router(refunds.router)
api_router.include_router(reviews.router)
api_router.include_router(shipping.router)
api_router.include_router(analytics.router)
api_router.include_router(ai_search.router)


if settings.FASTAPI_ENV == "development":
    api_router.include_router(private.router)
