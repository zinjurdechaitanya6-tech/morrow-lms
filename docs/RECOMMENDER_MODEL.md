# Recommender Model & Learning Loop

> **Status:** Implemented in [engine.py](../apps/reco/app/engine.py) and [data_store.py](../apps/reco/app/data_store.py) with TF-IDF content vectors and item-item co-occurrence scoring.

## 1. Hybrid Scoring Architecture (`/recommend/user`)
The recommender filters to active published, non-archived courses (`isPublished = true`, `archivedAt = null`) and combines three signals using the baseline hybrid weights (`0.48` content, `0.30` collaborative, `0.22` skill gap):
- **Content-Based (`0.48` weight):** Builds TF-IDF vectors (`TfidfVectorizer(stop_words="english", ngram_range=(1, 2))`) from each course's `title`, `description`, `tags`, and `skills`. Computes cosine similarity against the learner's profile query (declared `interests`, `skills`, and text of watched/enrolled courses), blended with explicit tag-interest overlap (`0.65 * tfidf_sim + 0.35 * tag_overlap`) when interests are present.
- **Collaborative & Item-Item Co-Occurrence (`0.30` weight):** Combines:
  1. **Peer-similarity score:** Top-3 similar peers (by Jaccard overlap on `interests` and `enrolled`), weighting peer `enrolled` (`1.0`), `watched` (`0.35`), `wishlisted` (`0.25`), and `viewed` (`0.15`).
  2. **Item-item co-occurrence score:** Normalized cosine co-occurrence across peer interaction weights (`enrolled=1.0`, `watched=0.35`, `wishlisted=0.25`, `viewed=0.15`) seeded by the learner's `enrolledCourseIds` (`1.0`) and `watchedCourseIds` (`0.5`).
- **Skill-Gap Scoring (`0.22` weight):** Measures the proportion of a course's target `skills` not yet in the learner's `skills`.

## 2. Similar Courses (`/recommend/similar`) & Skill Gap (`/recommend/skillgap`)
- **Similar Courses:** Combines TF-IDF cosine similarity (`0.60`), item-item co-occurrence (`0.25`), and same-category bonus (`0.15`), excluding `courseId`, `excludeCourseIds`, and archived/unpublished courses.
- **Skill Gap:** Ranks active courses not in `enrolledCourseIds` by unacquired `missingSkills` (optionally weighted with `targetRoleOrSkills`).

## 3. How the Model Learns from Activity
- Implicit and explicit signals (`ENROLL`, `WATCH`, `COMPLETE`, `QUIZ_PASS`, `RATE`, `WISHLIST`, `WISHLIST_REMOVE`) are logged to `LearningEvent` and forwarded via BullMQ `reco-sync` to `POST /internal/events`.
- `WISHLIST` adds and `WISHLIST_REMOVE` discards the course from the peer's `wishlisted` set in `CatalogStore.record_events`.
- Passing a quiz or completing a course awards `UserSkill` entries, shifting future **skill-gap** and **content** rankings.

## 4. Reusable Derived Index (`RecommenderIndex`)
- `get_or_build_index(snapshot)` caches the fitted `TfidfVectorizer`, TF-IDF matrix, and normalized item-item co-occurrence matrix (`RecommenderIndex`) keyed by a deterministic snapshot fingerprint (`compute_snapshot_fingerprint`).
- Repeated `recommend_for_user` and `recommend_similar` requests reuse the cached index without refitting TF-IDF or rebuilding co-occurrence.
- Any change to active course metadata (`title`, `description`, `tags`, `skills`, `is_published`, `is_archived`) or peer interaction state (`enrolled`, `watched`, `wishlisted`, `viewed` via `record_events` or DB refresh) changes the fingerprint and invalidates/rebuilds the index on the next request.

## 5. Cold Start & Resilience
- **Cold Start:** Learners with no `interests`, `skills`, `enrolledCourseIds`, or `watchedCourseIds` receive active courses ranked deterministically by `(score, avgRating, enrollmentCount)`.
- **Fallback:** If `apps/reco` is unreachable or times out, `apps/api` serves cached Redis results or top-rated/most-enrolled active courses from PostgreSQL.
