import hashlib
import logging
import math
import re
import uuid
from functools import lru_cache
from typing import Literal

from sqlmodel import Session

from app.core.config import settings
from app.core.db import engine
from app.core.logging_utils import normalize_vietnamese_text
from app.models.catalog import Product
from app.models.store import Store

logger = logging.getLogger(__name__)

TaskType = Literal["RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY"]
OFFLINE_PROVIDER = "offline:blake2b-768"


def get_gemini_provider_name() -> str:
    return f"gemini:{settings.EMBEDDING_MODEL}"


def get_active_embedding_provider() -> str:
    return get_gemini_provider_name() if settings.GEMINI_API_KEY else OFFLINE_PROVIDER


def l2_normalize(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vector))
    if norm == 0.0:
        out = [0.0] * len(vector)
        if out:
            out[0] = 1.0
        return out
    return [v / norm for v in vector]


def _offline_semantic_hash_embed(text: str, dim: int = 768) -> list[float]:
    """Deterministic L2-normalized feature-hashing fallback when GEMINI_API_KEY is unset."""
    vec = [0.0] * dim
    cleaned = text.lower().strip()
    ascii_cleaned = normalize_vietnamese_text(cleaned)

    tokens = re.findall(r"\w+", cleaned)
    ascii_tokens = re.findall(r"\w+", ascii_cleaned)

    features: list[tuple[str, float]] = []
    for tok in tokens:
        features.append((f"w:{tok}", 2.0))
    for tok in ascii_tokens:
        features.append((f"a:{tok}", 1.5))
    for i in range(len(ascii_tokens) - 1):
        features.append((f"bi:{ascii_tokens[i]}_{ascii_tokens[i + 1]}", 2.5))
    compact = " ".join(ascii_tokens)
    for i in range(max(0, len(compact) - 2)):
        gram = compact[i : i + 3]
        if gram.strip():
            features.append((f"c3:{gram}", 0.5))

    if not features:
        features.append(("empty", 1.0))

    for feat, weight in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign * weight

    return l2_normalize(vec)


@lru_cache(maxsize=256)
def _cached_embed_query(
    normalized_text: str,
    task_type: TaskType,
    provider_hint: str,
) -> tuple[tuple[float, ...], str]:
    dim = settings.EMBEDDING_DIM
    if provider_hint != OFFLINE_PROVIDER and settings.GEMINI_API_KEY:
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(
                api_key=settings.GEMINI_API_KEY,
                http_options=types.HttpOptions(timeout=5_000),
            )
            response = client.models.embed_content(
                model=settings.EMBEDDING_MODEL,
                contents=normalized_text,
                config=types.EmbedContentConfig(
                    output_dimensionality=dim,
                    task_type=task_type,
                ),
            )
            if response.embeddings and response.embeddings[0].values:
                raw_values = [float(v) for v in response.embeddings[0].values]
                return tuple(l2_normalize(raw_values)), get_gemini_provider_name()
        except Exception as exc:
            logger.warning(
                "Gemini embedding call failed (%s); falling back to offline provider",
                type(exc).__name__,
            )

    return tuple(_offline_semantic_hash_embed(normalized_text, dim=dim)), OFFLINE_PROVIDER


def embed_text_with_provider(
    text: str,
    task_type: TaskType = "RETRIEVAL_DOCUMENT",
) -> tuple[list[float], str]:
    """Return (768-dim unit L2 vector, provider_tag) to prevent cross-space cosine mixing."""
    cleaned = text.strip()
    if task_type == "RETRIEVAL_QUERY":
        vec_tuple, provider = _cached_embed_query(
            cleaned, task_type, get_active_embedding_provider()
        )
        return list(vec_tuple), provider
    vec_tuple, provider = _cached_embed_query(
        cleaned, task_type, get_active_embedding_provider()
    )
    return list(vec_tuple), provider


def embed_text(
    text: str,
    task_type: TaskType = "RETRIEVAL_DOCUMENT",
) -> list[float]:
    vec, _ = embed_text_with_provider(text, task_type=task_type)
    return vec


def build_product_embedding_text(product: Product, store_name: str = "") -> str:
    parts = [product.name]
    if product.description:
        parts.append(product.description)
    parts.append(f"loại: {product.fulfillment_type}")
    parts.append(f"giá: {product.base_price} VND")
    if store_name:
        parts.append(f"cửa hàng: {store_name}")
    return ". ".join(parts)


def reindex_product_embedding(product_id: uuid.UUID) -> None:
    """Background task helper to compute and persist product embedding + provider tag."""
    with Session(engine) as session:
        product = session.get(Product, product_id)
        if not product:
            return
        store = session.get(Store, product.store_id)
        text = build_product_embedding_text(product, store.name if store else "")
        vec, provider = embed_text_with_provider(text, "RETRIEVAL_DOCUMENT")
        product.embedding = vec
        product.embedding_provider = provider
        session.add(product)
        session.commit()
