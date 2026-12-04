# Data Flow & Event Pipelines

> **Status:** Implemented across `apps/web`, `apps/api`, `apps/reco`, Redis/BullMQ, and Meilisearch.

## 1. Core Request Flows
- **Authentication Flow (`/api/v1/auth`):** Client -> `apps/web` -> `apps/api` (`POST /auth/login` or `/register`) -> PostgreSQL user verification -> JWT access token + atomic Redis-rotated (`GETDEL`) refresh token.
- **Catalog & Search Flow (`/api/v1/courses`, `/api/v1/search`):** `apps/web` -> `apps/api` -> Meilisearch (`courses` index, with `q`, `category`, `level`, `skills`, `tags`, `minRating`, `sort`, and PostgreSQL fallback).
- **Course View & Recommendation Telemetry Flow (`/api/v1/interactions`):** Authenticated `apps/web` course detail view -> `POST /api/v1/interactions` (`{ courseId, eventType: "VIEW", source }`, `202 Accepted`) -> persists `LearningEvent(VIEW)` in PostgreSQL -> non-blocking `reco-sync` enqueue. Recommendation carousels/grids deduplicate impressions per `(userId, placement, courseId)` on the client and batch-record `RECO_IMPRESSION` via `POST /api/v1/interactions/impressions`; card clicks record `RECO_CLICK` with `placement`.
- **Admin Analytics Flow (`/api/v1/analytics/overview`):** Admin-only (`JwtAuthGuard` + `RolesGuard` + `Role.ADMIN`) endpoint aggregates PostgreSQL counts over `[from, to]` with zero user-level fields:
  - **Course CTR:** tracked course-card `RECO_CLICK` events / tracked course-card `RECO_IMPRESSION` events (all tracked placements: `catalog`, `explore`, and recommendation placements)
  - **Enrollment Conversion:** new `Enrollment` records / `LearningEvent(VIEW)`
  - **Lesson Completion Rate:** completed `LessonProgress` records / active `LessonProgress` records
  - **Quiz Pass Rate:** passed `QuizAttempt` records / total `QuizAttempt` records
  - **Recommendation CTR:** recommendation-placement `RECO_CLICK` events / recommendation-placement `RECO_IMPRESSION` events (excluding `catalog`/`explore`), plus per-`placement` breakdown in `recommendationByPlacement`
- **Learning & Progress Flow (`/api/v1/enrollments`, `/api/v1/lessons`, `/api/v1/progress`, `/api/v1/ratings`):** Domain-owned endpoints persist `Enrollment`, `LessonProgress`, `QuizAttempt`, `Rating`, `WishlistItem`, and their corresponding `LearningEvent`s (`ENROLL`, `WATCH`, `COMPLETE`, `QUIZ_PASS`, `RATE`, `WISHLIST`). Clients cannot forge these domain events via `/interactions`.

## 2. Asynchronous Event & Sync Pipelines (BullMQ + Redis)
1. **Search Sync (`search-sync` queue):** Course create/update/archive or rating aggregate update -> BullMQ job -> `apps/api` worker upserts published/active courses or removes unpublished/archived courses from Meilisearch `courses` index.
2. **Recommender Sync (`reco-sync` queue):** Domain actions (`ENROLL`, `WATCH`, `COMPLETE`, `QUIZ_PASS`, `RATE`, `WISHLIST`, `WISHLIST_REMOVE`) and `VIEW` interactions -> immediately invalidate `reco:user:{userId}`, `reco:skillgap:{userId}`, and `reco:similar:{courseId}` in Redis -> BullMQ job forwards event to `apps/reco` (`POST /internal/events`) with exponential backoff retries on non-2xx responses.
3. **Certificate Issuance:** When every lesson in an enrolled course is completed (including the server-side 90% watch rule for `VIDEO` lessons) AND every lesson with an attached quiz has a passing `QuizAttempt`, `evaluateAndFinalizeCourseCompletion` marks `Enrollment.status = COMPLETED`, awards `CourseSkill`s, and idempotently issues a verifiable `Certificate` record inside the PostgreSQL transaction.
4. **Scheduled Maintenance Jobs (`maintenance-jobs` queue):** Idempotently registered via BullMQ `upsertJobScheduler` with explicit retention (`removeOnComplete: { count: 50 }`, `removeOnFail: { count: 100 }`, `attempts: 3`, exponential backoff):
   - `nightly-reco-refresh` (`RECO_REFRESH_CRON`, default `0 2 * * *`): calls `apps/reco` `POST /internal/refresh` to rebuild the derived index.
   - `weekly-email-digest` (`WEEKLY_DIGEST_CRON`, default `0 9 * * 1`): documented no-op stub until `MAIL_PROVIDER_URL`/`SMTP_HOST` is wired.
   - `stale-event-purge` (`STALE_EVENT_PURGE_CRON`, default `0 3 * * *`): deletes `LearningEvent` rows older than `EVENT_RETENTION_DAYS` (default `90`).
