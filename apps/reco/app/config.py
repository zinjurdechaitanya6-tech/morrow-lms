from __future__ import annotations

import logging
import os
from dataclasses import dataclass

logger = logging.getLogger("morrow.reco.config")

DEV_FALLBACK_KEY = "dev_only_internal_service_key_not_for_production"


def _is_placeholder_or_weak(value: str | None) -> bool:
    if not value or len(value.strip()) < 16:
        return True
    lowered = value.strip().lower()
    return lowered.startswith("change_me") or lowered.startswith("dev_") or "placeholder" in lowered


@dataclass(frozen=True)
class Settings:
    app_env: str
    port: int
    internal_service_key: str
    database_url: str | None
    redis_url: str | None
    weight_content: float
    weight_collaborative: float
    weight_skill_gap: float


def load_settings() -> Settings:
    app_env = os.getenv("APP_ENV", "development").strip().lower()
    raw_key = os.getenv("INTERNAL_SERVICE_KEY", "").strip()

    if app_env == "production":
        if _is_placeholder_or_weak(raw_key):
            raise RuntimeError(
                "INTERNAL_SERVICE_KEY must be set to a non-placeholder secret (>= 16 chars) when APP_ENV=production."
            )
        service_key = raw_key
    elif raw_key:
        service_key = raw_key
    else:
        logger.warning("INTERNAL_SERVICE_KEY not set; using development-only fallback key.")
        service_key = DEV_FALLBACK_KEY

    return Settings(
        app_env=app_env,
        port=int(os.getenv("PORT", "8000")),
        internal_service_key=service_key,
        database_url=os.getenv("DATABASE_URL"),
        redis_url=os.getenv("REDIS_URL"),
        weight_content=float(os.getenv("WEIGHT_CONTENT", "0.48")),
        weight_collaborative=float(os.getenv("WEIGHT_COLLABORATIVE", "0.30")),
        weight_skill_gap=float(os.getenv("WEIGHT_SKILL_GAP", "0.22")),
    )
