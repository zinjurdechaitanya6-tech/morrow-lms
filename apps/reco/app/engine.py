from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from .data_store import CatalogSnapshot, CourseRecord, PeerProfile
from .schemas import (
    RecommendSimilarRequest,
    RecommendSkillGapRequest,
    RecommendUserRequest,
    SimilarRecommendationItem,
    SkillGapRecommendationItem,
    UserRecommendationItem,
)


def _jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    union = len(a | b)
    return len(a & b) / union if union > 0 else 0.0


def _active_courses(snapshot: CatalogSnapshot) -> list[CourseRecord]:
    return [c for c in snapshot.courses.values() if c.is_published and not c.is_archived]


def _course_document(course: CourseRecord) -> str:
    parts = [
        course.title,
        course.description,
        " ".join(course.tags),
        " ".join(course.skills),
    ]
    return " ".join(p.strip() for p in parts if p and p.strip())


def _build_tfidf_matrix(
    courses: List[CourseRecord],
) -> Tuple[TfidfVectorizer | None, np.ndarray | None, Dict[str, int]]:
    if not courses:
        return None, None, {}
    docs = [_course_document(c) for c in courses]
    if not any(docs):
        return None, None, {}
    try:
        vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2))
        matrix = vectorizer.fit_transform(docs)
        idx_by_id = {c.id: idx for idx, c in enumerate(courses)}
        return vectorizer, matrix, idx_by_id
    except ValueError:
        return None, None, {}


def _peer_course_weights(peer: PeerProfile) -> Dict[str, float]:
    weights: Dict[str, float] = {}
    for cid in peer.viewed:
        weights[cid] = max(weights.get(cid, 0.0), 0.15)
    for cid in peer.wishlisted:
        weights[cid] = max(weights.get(cid, 0.0), 0.25)
    for cid in peer.watched:
        weights[cid] = max(weights.get(cid, 0.0), 0.35)
    for cid in peer.enrolled:
        weights[cid] = max(weights.get(cid, 0.0), 1.0)
    return weights


def _build_item_cooccurrence(
    snapshot: CatalogSnapshot,
    active_ids: set[str],
) -> Dict[str, Dict[str, float]]:
    """Compute normalized item-item cosine co-occurrence from peer interaction weights."""
    item_norms: Dict[str, float] = {}
    pair_dots: Dict[str, Dict[str, float]] = {}

    for peer in snapshot.peers.values():
        p_weights = {
            cid: w for cid, w in _peer_course_weights(peer).items() if cid in active_ids
        }
        if not p_weights:
            continue
        for cid_a, w_a in p_weights.items():
            item_norms[cid_a] = item_norms.get(cid_a, 0.0) + w_a * w_a
            row = pair_dots.setdefault(cid_a, {})
            for cid_b, w_b in p_weights.items():
                if cid_a == cid_b:
                    continue
                row[cid_b] = row.get(cid_b, 0.0) + w_a * w_b

    cooc: Dict[str, Dict[str, float]] = {}
    for cid_a, neighbors in pair_dots.items():
        norm_a = math.sqrt(item_norms.get(cid_a, 0.0))
        if norm_a == 0.0:
            continue
        cooc[cid_a] = {}
        for cid_b, dot in neighbors.items():
            norm_b = math.sqrt(item_norms.get(cid_b, 0.0))
            if norm_b > 0.0:
                cooc[cid_a][cid_b] = dot / (norm_a * norm_b)
    return cooc


@dataclass
class RecommenderIndex:
    fingerprint: Tuple[Any, ...]
    active_courses: list[CourseRecord]
    active_ids: set[str]
    vectorizer: Optional[TfidfVectorizer]
    matrix: Any
    idx_by_id: Dict[str, int]
    cooc: Dict[str, Dict[str, float]]


_INDEX_CACHE: Dict[str, RecommenderIndex] = {}


def compute_snapshot_fingerprint(snapshot: CatalogSnapshot) -> Tuple[Any, ...]:
    course_sig = tuple(
        sorted(
            (
                c.id,
                c.title,
                c.description,
                c.category,
                tuple(c.tags),
                tuple(c.skills),
                c.is_published,
                c.is_archived,
            )
            for c in snapshot.courses.values()
        )
    )
    peer_sig = tuple(
        sorted(
            (
                p.id,
                tuple(sorted(p.enrolled)),
                tuple(sorted(p.watched)),
                tuple(sorted(p.wishlisted)),
                tuple(sorted(p.viewed)),
            )
            for p in snapshot.peers.values()
        )
    )
    return (course_sig, peer_sig)


def build_recommender_index(
    snapshot: CatalogSnapshot,
    fingerprint: Optional[Tuple[Any, ...]] = None,
) -> RecommenderIndex:
    active = _active_courses(snapshot)
    active_ids = {c.id for c in active}
    vectorizer, matrix, idx_by_id = _build_tfidf_matrix(active)
    cooc = _build_item_cooccurrence(snapshot, active_ids)
    fp = fingerprint if fingerprint is not None else compute_snapshot_fingerprint(snapshot)
    return RecommenderIndex(
        fingerprint=fp,
        active_courses=active,
        active_ids=active_ids,
        vectorizer=vectorizer,
        matrix=matrix,
        idx_by_id=idx_by_id,
        cooc=cooc,
    )


def get_or_build_index(snapshot: CatalogSnapshot) -> RecommenderIndex:
    fp = compute_snapshot_fingerprint(snapshot)
    cached = _INDEX_CACHE.get("default")
    if cached is not None and cached.fingerprint == fp:
        return cached
    rebuilt = build_recommender_index(snapshot, fingerprint=fp)
    _INDEX_CACHE["default"] = rebuilt
    return rebuilt


def clear_recommender_index_cache() -> None:
    _INDEX_CACHE.clear()


def recommend_for_user(
    req: RecommendUserRequest,
    snapshot: CatalogSnapshot,
    weight_content: float = 0.48,
    weight_collaborative: float = 0.30,
    weight_skill_gap: float = 0.22,
    index: Optional[RecommenderIndex] = None,
) -> list[UserRecommendationItem]:
    reco_index = index if index is not None else get_or_build_index(snapshot)
    active = reco_index.active_courses
    if not active:
        return []

    active_ids = reco_index.active_ids
    enrolled = set(req.enrolledCourseIds)
    watched = set(req.watchedCourseIds)
    interests = {i.strip().lower() for i in req.interests if i.strip()}
    user_skills = {s.strip().lower() for s in req.skills if s.strip()}

    # 1. Reuse TF-IDF content matrix across active courses
    vectorizer, matrix, idx_by_id = reco_index.vectorizer, reco_index.matrix, reco_index.idx_by_id
    tfidf_scores: Dict[str, float] = {}
    user_history_docs = [
        _course_document(snapshot.courses[cid])
        for cid in (watched | enrolled)
        if cid in snapshot.courses
    ]
    user_query_text = " ".join(
        part
        for part in [
            " ".join(sorted(interests)),
            " ".join(sorted(user_skills)),
            " ".join(user_history_docs),
        ]
        if part.strip()
    )
    if vectorizer is not None and matrix is not None and user_query_text.strip():
        user_vec = vectorizer.transform([user_query_text])
        sims = cosine_similarity(user_vec, matrix).ravel()
        for cid, idx in idx_by_id.items():
            tfidf_scores[cid] = float(max(0.0, sims[idx]))

    # 2. Peer collaborative similarity + item-item co-occurrence
    peer_sims: list[tuple[float, PeerProfile]] = []
    for peer in snapshot.peers.values():
        if peer.id == req.userId:
            continue
        peer_interests = {i.lower() for i in peer.interests}
        sim = _jaccard(interests, peer_interests)
        if enrolled and peer.enrolled:
            sim = max(sim, _jaccard(enrolled, peer.enrolled))
        peer_sims.append((sim, peer))

    peer_sims.sort(key=lambda pair: pair[0], reverse=True)
    top_peers = peer_sims[:3]
    sim_sum = sum(sim for sim, _ in top_peers) or 1.0

    cooc = reco_index.cooc
    seed_interactions: Dict[str, float] = {}
    for cid in watched:
        if cid in active_ids:
            seed_interactions[cid] = max(seed_interactions.get(cid, 0.0), 0.5)
    for cid in enrolled:
        if cid in active_ids:
            seed_interactions[cid] = max(seed_interactions.get(cid, 0.0), 1.0)
    seed_weight_sum = sum(seed_interactions.values())

    watched_courses = [snapshot.courses[cid] for cid in watched if cid in snapshot.courses]
    scored_rows: list[tuple[float, float, int, UserRecommendationItem]] = []

    for course in active:
        if course.id in enrolled:
            continue

        course_tags = {t.lower() for t in course.tags}
        course_skills = {s.lower() for s in course.skills}

        tag_overlap = (
            len(course_tags & interests) / max(1, len(course_tags))
            if course_tags and interests
            else 0.0
        )
        tfidf_sim = tfidf_scores.get(course.id, 0.0)
        content_score = (
            0.65 * tfidf_sim + 0.35 * tag_overlap
            if interests
            else tfidf_sim
        )

        peer_score = (
            sum(
                sim
                * (
                    (1.0 if course.id in peer.enrolled else 0.0)
                    + (0.35 if course.id in peer.watched else 0.0)
                    + (0.25 if course.id in peer.wishlisted else 0.0)
                    + (0.15 if course.id in peer.viewed else 0.0)
                )
                for sim, peer in top_peers
            )
            / sim_sum
        )

        cooc_score = (
            sum(
                w * cooc.get(seed_cid, {}).get(course.id, 0.0)
                for seed_cid, w in seed_interactions.items()
            )
            / seed_weight_sum
            if seed_weight_sum > 0.0
            else 0.0
        )

        collaborative_score = (
            0.5 * peer_score + 0.5 * cooc_score
            if seed_weight_sum > 0.0
            else peer_score
        )

        gap_score = (
            len([s for s in course_skills if s not in user_skills]) / max(1, len(course_skills))
            if course_skills
            else 0.0
        )

        total_score = (
            weight_content * content_score
            + weight_collaborative * collaborative_score
            + weight_skill_gap * gap_score
        )

        watched_match = next(
            (wc for wc in watched_courses if set(t.lower() for t in wc.tags) & course_tags),
            None,
        )
        if watched_match is not None:
            reason = f"Because you watched {watched_match.title}"
        elif gap_score > 0.65 and content_score == 0.0 and collaborative_score == 0.0:
            reason = "Popular with learners on Morrow"
        elif gap_score > 0.65:
            reason = "Build a skill you haven't explored yet"
        elif content_score > 0.15:
            reason = f"Picked for your interest in {course.category}"
        else:
            reason = "Popular with learners like you"

        item = UserRecommendationItem(
            courseId=course.id,
            score=round(total_score, 4),
            contentScore=round(content_score, 4),
            collaborativeScore=round(collaborative_score, 4),
            skillGapScore=round(gap_score, 4),
            reason=reason,
        )
        scored_rows.append((item.score, course.avg_rating, course.enrollment_count, item))

    scored_rows.sort(key=lambda row: (row[0], row[1], row[2]), reverse=True)
    return [row[3] for row in scored_rows[: req.limit]]


def recommend_similar(
    req: RecommendSimilarRequest,
    snapshot: CatalogSnapshot,
    index: Optional[RecommenderIndex] = None,
) -> list[SimilarRecommendationItem]:
    target = snapshot.courses.get(req.courseId)
    if target is None or not target.is_published or target.is_archived:
        return []

    reco_index = index if index is not None else get_or_build_index(snapshot)
    active = reco_index.active_courses
    if not active:
        return []

    excluded = set(req.excludeCourseIds) | {req.courseId}

    vectorizer, matrix, idx_by_id = reco_index.vectorizer, reco_index.matrix, reco_index.idx_by_id
    tfidf_sims: Dict[str, float] = {}
    if vectorizer is not None and matrix is not None and req.courseId in idx_by_id:
        target_vec = matrix[idx_by_id[req.courseId]]
        sims = cosine_similarity(target_vec, matrix).ravel()
        for cid, col_idx in idx_by_id.items():
            tfidf_sims[cid] = float(max(0.0, sims[col_idx]))

    target_cooc = reco_index.cooc.get(req.courseId, {})

    results: list[SimilarRecommendationItem] = []
    for course in active:
        if course.id in excluded:
            continue

        content_sim = tfidf_sims.get(course.id, 0.0)
        co_score = target_cooc.get(course.id, 0.0)
        category_bonus = 0.15 if course.category.lower() == target.category.lower() else 0.0

        score = 0.60 * content_sim + 0.25 * co_score + category_bonus
        reason = (
            f"Learners who explored {target.title} also took this"
            if co_score > 0.25
            else f"Similar skills and topics to {target.title}"
        )

        results.append(
            SimilarRecommendationItem(
                courseId=course.id,
                score=round(score, 4),
                reason=reason,
            )
        )

    results.sort(key=lambda item: item.score, reverse=True)
    return results[: req.limit]


def recommend_skillgap(
    req: RecommendSkillGapRequest,
    snapshot: CatalogSnapshot,
) -> list[SkillGapRecommendationItem]:
    current = {s.strip().lower() for s in req.currentSkills if s.strip()}
    targets = {s.strip().lower() for s in req.targetRoleOrSkills if s.strip()}
    enrolled = set(req.enrolledCourseIds)

    results: list[SkillGapRecommendationItem] = []
    for course in _active_courses(snapshot):
        if course.id in enrolled:
            continue

        missing = [s for s in course.skills if s.lower() not in current]
        if not missing:
            continue

        missing_lower = {s.lower() for s in missing}
        base_gap = len(missing) / max(1, len(course.skills))
        target_overlap = len(missing_lower & targets) / max(1, len(targets)) if targets else 0.0
        score = 0.6 * base_gap + 0.4 * target_overlap if targets else base_gap

        preview = ", ".join(missing[:2])
        reason = f"Helps you build: {preview}"

        results.append(
            SkillGapRecommendationItem(
                courseId=course.id,
                score=round(score, 4),
                missingSkills=missing,
                reason=reason,
            )
        )

    results.sort(key=lambda item: item.score, reverse=True)
    return results[: req.limit]
