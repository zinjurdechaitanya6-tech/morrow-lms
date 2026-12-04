from __future__ import annotations

import hmac
from typing import Any, Optional
from fastapi import Depends, FastAPI, Header, HTTPException, status

from .config import load_settings
from .data_store import CatalogStore
from .engine import (
    clear_recommender_index_cache,
    get_or_build_index,
    recommend_for_user,
    recommend_similar,
    recommend_skillgap,
)
from .schemas import (
    InternalEventsBatchRequest,
    RecommendSimilarRequest,
    RecommendSimilarResponse,
    RecommendSkillGapRequest,
    RecommendSkillGapResponse,
    RecommendUserRequest,
    RecommendUserResponse,
)

settings = load_settings()
store = CatalogStore(settings.database_url)

app = FastAPI(title="Morrow Hybrid Recommender", version="0.1.0")


def verify_internal_key(x_internal_service_key: Optional[str] = Header(default=None)) -> None:
    if not x_internal_service_key or not hmac.compare_digest(
        x_internal_service_key, settings.internal_service_key
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid internal service key",
        )


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post(
    "/recommend/user",
    response_model=RecommendUserResponse,
    dependencies=[Depends(verify_internal_key)],
)
def recommend_user(payload: RecommendUserRequest) -> RecommendUserResponse:
    snapshot = store.get_snapshot()
    items = recommend_for_user(
        payload,
        snapshot,
        weight_content=settings.weight_content,
        weight_collaborative=settings.weight_collaborative,
        weight_skill_gap=settings.weight_skill_gap,
    )
    return RecommendUserResponse(items=items, method="hybrid")


@app.post(
    "/recommend/similar",
    response_model=RecommendSimilarResponse,
    dependencies=[Depends(verify_internal_key)],
)
def recommend_similar_courses(payload: RecommendSimilarRequest) -> RecommendSimilarResponse:
    snapshot = store.get_snapshot()
    items = recommend_similar(payload, snapshot)
    return RecommendSimilarResponse(items=items)


@app.post(
    "/recommend/skillgap",
    response_model=RecommendSkillGapResponse,
    dependencies=[Depends(verify_internal_key)],
)
def recommend_skill_gap(payload: RecommendSkillGapRequest) -> RecommendSkillGapResponse:
    snapshot = store.get_snapshot()
    items = recommend_skillgap(payload, snapshot)
    return RecommendSkillGapResponse(items=items)


@app.post("/internal/events", dependencies=[Depends(verify_internal_key)])
def ingest_events(payload: InternalEventsBatchRequest) -> dict[str, int]:
    accepted = store.record_events(payload.events)
    return {"accepted": accepted}


@app.post("/internal/refresh", dependencies=[Depends(verify_internal_key)])
def refresh_index() -> dict[str, Any]:
    clear_recommender_index_cache()
    snapshot = store.get_snapshot()
    index = get_or_build_index(snapshot)
    return {"status": "refreshed", "courses": len(index.active_ids)}
