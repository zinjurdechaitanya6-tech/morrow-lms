# Execution & Validation Log

This file tracks every implementation phase, what was built, and how to validate each step.

---

## Step 1 — Architecture & Workspace Scaffolding
- **Completed:** Inspected vanilla prototype, authored [ARCHITECTURE.md](./ARCHITECTURE.md), and scaffolded `/apps/{web,api,reco}` and `/infra` configuration templates without modifying the working prototype.
- **Validation:**
  - Verify directory layout exists (`apps/web`, `apps/api`, `apps/reco`, `infra`, `docs`).
  - Verify existing prototype still starts cleanly: `node --check server.js` and `npm start` -> `http://localhost:3000`.

## Step 2 — Prisma Data Model & Seed Script
- **Completed:**
  - Implemented full relational schema in [schema.prisma](../apps/api/prisma/schema.prisma) covering users/roles, courses/instructors, tags, skills, explicit `UserSkill` metadata, modules/lessons, isolated quiz answer keys (`QuizQuestionAnswer`), quiz attempts/responses, enrollments, lesson progress, ratings, wishlists, certificates, and learning events.
  - Added idempotent seed script in [seed.ts](../apps/api/prisma/seed.ts) for the 8 prototype courses, 6 instructors, admin, and `demo` + `u1`–`u5` learner profiles/interactions.
  - Updated [apps/api/package.json](../apps/api/package.json) with `prisma:format`, `prisma:validate`, `prisma:generate`, `prisma:seed`, and `tsx`.
  - Replaced machine-specific `file://` links in `docs/` with relative links and documented application-level invariants in [DATASET_AND_SCHEMA.md](./DATASET_AND_SCHEMA.md).
- **Validation:**
  - `cd apps/api && npx prisma format`
  - `cd apps/api && npx prisma validate`
  - `cd apps/api && npx prisma generate`
## Step 3 — Core LMS API (`apps/api`)
- **Completed:**
  - Implemented NestJS bootstrap ([main.ts](../apps/api/src/main.ts), [app.module.ts](../apps/api/src/app.module.ts), [nest-cli.json](../apps/api/nest-cli.json)) with global `/api/v1` prefix, CORS, and `ValidationPipe`.
  - Implemented `PrismaModule`, `RedisModule`, salted `scrypt` password utilities, and `JwtAuthGuard` / `OptionalJwtAuthGuard` / `RolesGuard`.
  - Implemented `AuthModule`, `CoursesModule` (with wishlists), `EnrollmentsModule`, `LessonsModule` (with quizzes & isolated answer keys), `ProgressModule` (with certificates), and `RatingsModule`.
  - Updated [apps/api/package.json](../apps/api/package.json) and [apps/api/.env.example](../apps/api/.env.example), and documented local dev seed credentials (`SEED_DEFAULT_PASSWORD`) in [DATASET_AND_SCHEMA.md](./DATASET_AND_SCHEMA.md).
## Step 3 Review Fixes — Hardening & Behavioral Corrections
- **Completed:**
  - Changed `DELETE /courses/:id` to archive/unpublish (`isPublished = false`, `archivedAt`) instead of hard-deleting, preserving enrollments, progress, ratings, certificates, and learning events.
  - Added `jwt-secrets.util.ts` to fail fast in `NODE_ENV=production` when `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` are missing or placeholders, while keeping explicit dev-only fallbacks.
  - Switched refresh-token rotation to atomic Redis `GETDEL` (`RedisService.consumeRefreshToken`).
  - Updated `POST /progress/events` (`watchedSeconds` = interval delta) and `GET /progress/me` to aggregate `watchedSecondsDelta` from `LearningEvent`s over the last 7 days.
  - Added Redis cache invalidation (`reco:user:{userId}`, `reco:skillgap:{userId}`) when `POST /lessons/:id/quiz/submit` awards skills.
  - Added explicit `parseTcpPort` validation (`1..65535`) for `PORT` in `main.ts`.
  - Refined course archive rules: excluded archived courses from catalog, wishlists, and new enrollments; preserved course detail & lesson access for already-enrolled learners; enabled restoration via `PATCH /courses/:id` (`isPublished: true` clears `archivedAt`); updated `seed.ts` upserts to set `archivedAt: null`.
## Step 4 — Search & Hybrid Recommender (`apps/reco` + Meilisearch + BullMQ)
- **Completed:**
  - Implemented `apps/reco` FastAPI service (`app/main.py`, `app/config.py`, `app/schemas.py`, `app/data_store.py`, `app/engine.py`, `tests/test_engine.py`) with `/health`, `/recommend/user`, `/recommend/similar`, `/recommend/skillgap`, and `/internal/events`, preserving baseline weights (`0.48`, `0.30`, `0.22`) and excluding archived/unpublished courses.
  - Added [infra/meilisearch/bootstrap.sh](../infra/meilisearch/bootstrap.sh) and `SearchModule` (`GET /search` + index settings init + PostgreSQL fallback).
  - Added `WorkersModule` (`SyncQueueService`) with BullMQ `search-sync` and `reco-sync` queues/workers and wired `CoursesService`, `RatingsService`, `EnrollmentsService`, `LessonsService`, and `ProgressService`.
  - Added `RecommendationsModule` (`GET /recommendations/user`, `GET /recommendations/similar/:courseId`, `GET /recommendations/skillgap`) with Redis caching (full ranked set cached and sliced to `limit` on read), PostgreSQL hydration, and graceful fallback.
  - Added idempotent initial Meilisearch reindex script (`apps/api/prisma/reindex-search.ts`, `npm run search:reindex`, loads `apps/api/.env` via `dotenv/config`), wired `WISHLIST` and `WISHLIST_REMOVE` events into `reco-sync` + collaborative scoring (`0.25` weight), and enforced BullMQ retry on non-2xx `/internal/events` responses.
- **Validation:**
  - `cd apps/reco && python3 -m py_compile app/*.py tests/*.py`
  - `cd apps/reco && python3 -m unittest discover -s tests` (requires `pydantic` / `fastapi` installed)
  - `cd apps/api && npm run prisma:validate && npm run prisma:generate && npm run build` (requires `npm install` first)
## Step 5 — Next.js Frontend (`apps/web`)
- **Completed:**
  - Ported Morrow editorial design into `apps/web` (`postcss.config.mjs`, `globals.css`, `layout.tsx`, `app-shell.tsx`, `course-card.tsx`) connected to `NEXT_PUBLIC_API_URL`.
  - Implemented JWT session + single-flight `POST /auth/refresh` client (`api.ts`, `auth-provider.tsx`).
  - Implemented student flows (`/`, `/login`, `/register`, `/explore`, `/courses/[id]`, `/learn/[courseId]`, `/my-learning`, `/wishlist`, `/certificates`, `/certificates/[id]`) and role-aware instructor/admin studio (`/studio`).
  - Addressed Step 5 review items: preserved rotated JWT tokens via `saveStoredUser`, implemented media-time `<video>` playback delta tracking via `timeupdate`/`seeking`/`waiting` (excluding buffering, seeking, pause, and hidden tabs; separate from `COMPLETE`), replaced `cdn.morrow.local` URLs with playable CC0 sample MP4, isolated course detail loading from ratings 404s, added `lastWatchedCourse` to `GET /progress/me` to drive "Because you watched..." (hidden when empty), and added `GET /courses/manage` + nested quiz-builder in `/studio`.
  - Documented transport-only `WISHLIST_REMOVE` semantics in [ARCHITECTURE.md](./ARCHITECTURE.md).
- **Validation:**
  - `cd apps/web && npm run build` (requires `npm install` first).

## Integration-Readiness Review
- **Verified Contracts & Types:**
  - `ProgressService.getMyProgress` (`lastWatchedCourse` via `LearningEvent` `WATCH`/`COMPLETE` for `isPublished: true, archivedAt: null`) matches [schema.prisma](../apps/api/prisma/schema.prisma) and `HomePage` ([page.tsx](../apps/web/src/app/page.tsx)) + `RecommendationsService.getSimilarRecommendations`.
  - `LearnCoursePage` ([learn/[courseId]/page.tsx](../apps/web/src/app/learn/[courseId]/page.tsx)) `CourseProgressResponse` and `POST /progress/events` payloads match `ProgressService.getCourseProgress` and `RecordProgressEventDto`.
  - Seed (`apps/api/prisma/seed.ts`) and Studio (`apps/web/src/app/studio/page.tsx`) contain zero `cdn.morrow.local` references and use a playable CC0 sample MP4.
- **Fix Applied:**
  - Added `activeLessonIdRef` guard in `LearnCoursePage.flushWatchDelta` so transient network errors during lesson switches never re-credit old watch seconds to the newly selected lesson.
- **Checks Supported Without External Installs:**
  - `node --check server.js` (prototype intact)
  - `cd apps/reco && python3 -m py_compile app/*.py tests/*.py` (Python syntax check)
  - `grep -rn "cdn.morrow.local" apps/ infra/` (no stale CDN URLs)
- **Checks Requiring Dependencies or Browser (Now Executed Below):**
  - `apps/api`: `npm install && npm run prisma:validate && npm run prisma:generate && npm run build`
  - `apps/reco`: `pip install -r requirements.txt && python3 -m unittest discover -s tests`
  - `apps/web`: `npm install && npm run build`
  - Browser / E2E: Live playback `timeupdate`/`seeking`/`waiting`, Home "Because you watched…", failed watch-event, and lesson switching.

## Dependency-Enabled Validation & Build Fixes
- **Fixes Applied:**
  - `apps/reco/app/{config,data_store,main}.py`: Added `from __future__ import annotations` and `Optional[str]` in `verify_internal_key` for Python 3.9 compatibility.
  - `apps/api/src/auth/auth.service.ts`: Cast `expiresIn` to `JwtSignOptions['expiresIn']` for `@nestjs/jwt` v11.
  - `apps/api/tsconfig.json`: Added `"rootDir": "./src"`, `"include": ["src/**/*.ts"]`, and `"incremental": false` so clean and repeat `npm run build` runs reliably emit `dist/main.js` (1199 bytes) even with `deleteOutDir: true`.
  - `apps/web/src/app/layout.tsx`: Removed `next/font/google` build-time font fetching so `next build` succeeds offline.
- **Commands & Outcomes:**
  - `cd apps/api && npm install` -> **Passed** (398 packages).
  - `cd apps/web && npm install` -> **Passed** (48 packages).
  - `cd apps/reco && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt` -> **Passed**.
  - `cd apps/reco && .venv/bin/python -m unittest discover -s tests -v` -> **Passed** (4/4 tests `ok`).
  - `cd apps/api && rm -rf dist tsconfig.tsbuildinfo && npm run build && test -f dist/main.js` -> **Passed** (`dist/main.js` emitted); repeat `npm run build && test -f dist/main.js` -> **Passed** (`dist/main.js` still emitted).
  - `cd apps/api && DATABASE_URL="postgresql://morrow:change_me_local@localhost:5432/morrow_lms?schema=public" npm run prisma:validate && DATABASE_URL="postgresql://morrow:change_me_local@localhost:5432/morrow_lms?schema=public" npm run prisma:generate` -> **Passed**.
  - `cd apps/web && npm run build` -> **Passed** (11/11 pages generated).

## Full-Stack Startup & Live API Verification
- **Backing Services & Seed:**
  - `POSTGRES_PORT=5433 docker compose -f infra/docker-compose.yml up -d` -> **Passed** (`morrow-postgres` `:5433`, `morrow-redis` `:6379`, `morrow-meilisearch` `:7700`; `:5433` used because `:5432` was allocated on host).
  - `cd apps/api && npx prisma db push && npm run prisma:seed && npm run search:reindex` -> **Passed** (`8` courses, `6` instructors, `6` learner profiles, `1` admin seeded; `8` active published courses indexed in Meilisearch).
- **Service Health Endpoints:**
  - `curl -fsS http://localhost:7700/health` -> `{"status":"available"}`
  - `curl -fsS http://127.0.0.1:8000/health` -> `{"status":"ok"}`
  - `curl -fsS "http://localhost:4001/api/v1/courses?limit=1"` -> `200 OK` (`PORT=4001 npm run start:prod` used because `:4000` was in use on host)
  - `curl -fsS "http://localhost:3001/"` -> `200 OK`
- **Live API Integration Results:**
  - `POST /api/v1/auth/login` (`demo@morrow.local`) -> `200`, JWT issued.
  - `GET /api/v1/progress/me` -> `200`, `lastWatchedCourse: {"id":"c7","title":"Research that moves people"}`.
  - `GET /api/v1/recommendations/similar/c7?limit=3` -> `200`, `fallback: false`, items `["c2", "c1", "c6"]` from live FastAPI recommender.
  - `GET /api/v1/search?q=storytelling` -> `200`, `totalHits: 3`, items `["c1", "c3", "c8"]` from live Meilisearch.
- **Superseded Browser Attempts:**
  - Earlier `browser` subagent attempts via `chrome_devtools` MCP failed with `Could not find DevToolsActivePort for chrome at /Users/chaitanya/Library/Application Support/Google/Chrome/DevToolsActivePort` because Chrome was not running with remote debugging enabled. **Superseded** by the final Chrome CDP verification run below.

## Final Browser Verification (Chrome CDP — Passed)
- **Browser Setup:** Launched HeadlessChrome `158.0.8127.89` with `--remote-debugging-port=9222 --user-data-dir=/tmp/morrow-chrome-debug` and drove it via `verify-browser.mjs` over CDP (`ws://127.0.0.1:9222/devtools/browser/...`).
- **Observed Results:**
  - **Login & Home "Because you watched…":** Signed in as `demo@morrow.local`; redirected to `/`; confirmed `"Because you watched Research that moves people"` rendered with recommended course cards.
  - **Video Element Load (`/learn/c1`):** `<video>` rendered with `src="https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"`, `readyState: 4`, `duration: 5.055`, `error: null`.
  - **Normal Playback (`0 -> 3.0s`):** `POST /api/v1/progress/events` returned `201` with `{ courseId: "c1", lessonId: "c1-l1", eventType: "WATCH", watchedSeconds: 3 }`.
  - **Seeking (`3.0s -> 25.0s`) & Buffering (`waiting`):** `0` watch events emitted; seek jump and buffering excluded.
  - **Hidden Tab (`visibilityState = 'hidden'`):** `0` watch events emitted while tab hidden.
  - **Failed Watch-Event & Lesson Switch:** Simulated `500` on `3s` flush for `c1-l1` -> re-credited and flushed `watchedSeconds: 4` (`201`) after `1s` more playback on `c1-l1`. Simulated `500` on `c1-l1` during switch to `c1-l2` (`Field notes & key takeaways`) -> `0` seconds leaked to `c1-l2`.
- **Root Prototype Check:** `node --check server.js` -> **Passed** (unchanged).
- **Remaining Blockers:** None for the verified Home and video watch-tracking flows. (Temporary daemons were stopped after verification.)

## Helmet Security Headers (`apps/api/src/main.ts`)
- **Change Applied:** Installed `helmet` in `apps/api` and registered `app.use(helmet())` in [main.ts](../apps/api/src/main.ts), preserving `CORS_ORIGIN`, `/api/v1` global prefix, `ValidationPipe`, `parseTcpPort`, and token-based auth (no cookie parsing added).
- **Verification Commands & Results:**
  - `cd apps/api && npm install helmet` -> **Passed**.
  - `cd apps/api && npm run build && test -f dist/main.js` -> **Passed** (`nest build` exited `0`).
  - `cd apps/api && PORT=4001 npm run start:prod` -> **Passed** (`Nest application successfully started`, stopped cleanly after check).
  - `curl -isS "http://localhost:4001/api/v1/courses?limit=1"` -> **Passed** (`200 OK` with Helmet headers `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy`, `Strict-Transport-Security`, plus `Access-Control-Allow-Origin: http://localhost:3001`).
  - `node --check server.js` -> **Passed** (root prototype unchanged).


## Search Tag Filtering (`GET /api/v1/search?tags=...`)
- **Changes Applied:**
  - Added validated optional `tags` query parameter to [search.dto.ts](../apps/api/src/search/dto/search.dto.ts).
  - Updated [search.service.ts](../apps/api/src/search/search.service.ts) to parse comma-separated `tags`, filter Meilisearch queries (`tags = "..."` OR-joined, `isPublished = true`), include `tags` in facets, and apply case-insensitive tag filtering (`isPublished: true`, `archivedAt: null`) in the PostgreSQL fallback.
  - Added unit tests in [search.service.spec.ts](../apps/api/src/search/search.service.spec.ts) and updated [ARCHITECTURE.md](./ARCHITECTURE.md).
- **Verification Commands & Results:**
  - `cd apps/api && npm run build && npx tsx --test src/search/search.service.spec.ts` -> **Passed** (`nest build` exited `0`; `3/3` unit tests passed covering DTO validation, Meilisearch tag filter construction, and PostgreSQL fallback with `isPublished: true, archivedAt: null`).
  - `curl -fsS "http://localhost:4001/api/v1/search?tags=ai"` (against live Meilisearch) -> **Passed** (`totalHits: 1`, `c5`).
  - `curl -fsS "http://localhost:4001/api/v1/search?tags=storytelling,design"` (against live Meilisearch) -> **Passed** (`totalHits: 3`, `["c1", "c6", "c7"]`).
  - `node --check server.js` -> **Passed** (root prototype unchanged).


## Step 5 — Recommender Upgrade (TF-IDF + Item-Item Co-Occurrence)
- **Changes Applied:**
  - Added `description` to `CourseRecord`, `SEED_COURSES`, and PostgreSQL catalog queries in [data_store.py](../apps/reco/app/data_store.py).
  - Upgraded [engine.py](../apps/reco/app/engine.py) with `scikit-learn` TF-IDF vectors (`title`, `description`, `tags`, `skills`) and normalized item-item co-occurrence scoring across `recommend_for_user` and `recommend_similar`, preserving existing API contracts, `recommend_skillgap`, and archived/unpublished exclusions.
  - Expanded [test_engine.py](../apps/reco/tests/test_engine.py) and updated [RECOMMENDER_MODEL.md](./RECOMMENDER_MODEL.md).
- **Verification Commands & Results:**
  - `cd apps/reco && .venv/bin/python -m unittest discover -s tests -v` -> **Passed** (`6/6` tests `ok`: exclusions, TF-IDF description/title similarity, item-item co-occurrence, cold-start ranking, skill-gap, and wishlist add/remove).
  - `cd apps/api && npm run build && test -f dist/main.js` -> **Passed** (`nest build` exited `0`).
  - `node --check server.js` -> **Passed** (root prototype unchanged).


## Step 6 — Course VIEW Interactions (`POST /api/v1/interactions`)
- **Changes Applied:**
  - Added `InteractionsModule` (`apps/api/src/interactions/`) with `JwtAuthGuard`, `RecordInteractionDto` (strictly `eventType: "VIEW"`), `LearningEvent(VIEW)` persistence, and non-blocking `SyncQueueService.enqueueRecoEvent` (`202 Accepted`).
  - Wired `apps/web/src/app/courses/[id]/page.tsx` to send a non-blocking `POST /api/v1/interactions` `VIEW` event once per `(user.id, courseId)` visit.
  - Added `apps/api/src/interactions/interactions.service.spec.ts` and updated [DATA_FLOW.md](./DATA_FLOW.md) and [MODULES.md](./MODULES.md).
- **Verification Commands & Results:**
  - `cd apps/api && npm run build && npx tsx --test src/interactions/interactions.service.spec.ts src/search/search.service.spec.ts` -> **Passed** (`nest build` exited `0`; `7/7` tests passed covering `VIEW` validation, rejection of forged domain event types, `JwtAuthGuard`, persistence, non-blocking queueing, and inaccessible course rejection).
  - `cd apps/web && npm run build` -> **Passed** (`11/11` pages compiled and type-checked).
  - `node --check server.js` -> **Passed** (root prototype unchanged).


## Recommender VIEW Signal Integration
- **Changes Applied:**
  - Added `viewed: set[str]` to `PeerProfile` in [data_store.py](../apps/reco/app/data_store.py), populated from `POST /internal/events` (`VIEW`) and PostgreSQL `LearningEvent` (`"eventType" = 'VIEW'`).
  - Added `0.15` view weight (weaker than `0.25` wishlisted, `0.35` watched, and `1.0` enrolled) to `_peer_course_weights`, `recommend_for_user`, and `compute_snapshot_fingerprint` in [engine.py](../apps/reco/app/engine.py) so `VIEW` updates invalidate `RecommenderIndex`.
  - Added `test_view_event_ingestion_ranking_and_cache_invalidation` and `test_postgres_loaded_view_events_populate_peer_viewed` in [test_engine.py](../apps/reco/tests/test_engine.py); updated [RECOMMENDER_MODEL.md](./RECOMMENDER_MODEL.md).
- **Verification Commands & Results:**
  - `cd apps/reco && .venv/bin/python -m unittest discover -s tests -v` -> **Passed** (`9/9` tests `ok`).
  - `cd apps/api && npm run build && test -f dist/main.js` -> **Passed** (`nest build` exited `0`).
  - `cd apps/web && npm run build` -> **Passed** (`11/11` pages).
  - `node --check server.js` -> **Passed** (root prototype unchanged).


## Step 7 — Frontend Profile & Explore Skills/Tags Filters
- **Changes Applied:**
  - Added authenticated [profile/page.tsx](../apps/web/src/app/profile/page.tsx) displaying user info, weekly learning focus, interests (linking to `/explore?tags=...`), and acquired skills (`GET /auth/me`, `GET /progress/me`), and added `Profile` to signed-in navigation in [app-shell.tsx](../apps/web/src/components/app-shell.tsx).
  - Added `skills` and `tags` comma-separated filters to [explore/page.tsx](../apps/web/src/app/explore/page.tsx) via [search-params.ts](../apps/web/src/lib/search-params.ts) (`buildSearchQueryParams`), preserving `category`, `level`, `minRating`, `sort`, and pagination. Kept `/studio` role-gated for `INSTRUCTOR`/`ADMIN`.
  - Added [search-params.test.ts](../apps/web/src/lib/search-params.test.ts) and updated [MODULES.md](./MODULES.md).
- **Verification Commands & Results:**
  - `cd apps/web && node --test src/lib/search-params.test.ts && npm run build` -> **Passed** (`2/2` tests passed; `12/12` Next.js pages compiled and type-checked).
  - `cd apps/api && npm run build && npx tsx --test src/interactions/interactions.service.spec.ts src/search/search.service.spec.ts` -> **Passed** (`nest build` exited `0`; `7/7` API tests passed).
  - `node --check server.js` -> **Passed** (root prototype unchanged).


## Step 8 — 90% Video Watch Rule & Quiz-Pass Gating
- **Changes Applied:**
  - Added shared `evaluateAndFinalizeCourseCompletion` in [course-completion.util.ts](../apps/api/src/progress/course-completion.util.ts) requiring every lesson to be completed AND every attached quiz to have a passing `QuizAttempt` before marking `Enrollment.status = COMPLETED`, awarding `CourseSkill`s, and issuing a `Certificate`.
  - Updated [progress.service.ts](../apps/api/src/progress/progress.service.ts) to enforce the server-side 90% `durationSeconds` threshold for `VIDEO` lessons (rejecting premature `COMPLETE`, auto-completing once at `>= 90%` without duplicate `COMPLETE` events), and updated [lessons.service.ts](../apps/api/src/lessons/lessons.service.ts) to finalize course completion/certificate on quiz pass.
  - Updated [learn/[courseId]/page.tsx](../apps/web/src/app/learn/%5BcourseId%5D/page.tsx) to auto-complete `VIDEO` lessons once at 90% without duplicates, keep explicit completion for `TEXT` lessons, and present quizzes only after lesson completion.
  - Added [progress.service.spec.ts](../apps/api/src/progress/progress.service.spec.ts) and updated [MODULES.md](./MODULES.md) and [DATA_FLOW.md](./DATA_FLOW.md).
- **Verification Commands & Results:**
  - `cd apps/api && npm run build && npx tsx --test src/progress/progress.service.spec.ts src/interactions/interactions.service.spec.ts src/search/search.service.spec.ts` -> **Passed** (`nest build` exited `0`; `10/10` API tests passed).
  - `cd apps/web && npm run build` -> **Passed** (`12/12` Next.js pages compiled and type-checked).
  - `node --check server.js` -> **Passed** (root prototype unchanged).


## Step 9 — Skill-Gap Target Career/Skills UI
- **Changes Applied:**
  - Added [skillgap.ts](../apps/web/src/lib/skillgap.ts) (`CAREER_TARGET_PRESETS`, `AVAILABLE_TARGET_SKILLS`, `selectCareerPreset`, `toggleTargetSkill`, `buildSkillGapPath`) and [skillgap.test.ts](../apps/web/src/lib/skillgap.test.ts).
  - Updated [page.tsx](../apps/web/src/app/page.tsx) ("Build a skill" tab) with a target career preset dropdown and toggleable skill chips sending comma-separated `targetSkills` to `GET /recommendations/skillgap`, plus a skill-gap empty state, keeping "Recommended for you" and course-page "Similar courses" intact.
  - Updated [course-card.tsx](../apps/web/src/components/course-card.tsx) to display `missingSkills` badges; updated [MODULES.md](./MODULES.md).
- **Verification Commands & Results:**
  - `cd apps/web && node --test src/lib/search-params.test.ts src/lib/skillgap.test.ts && npm run build` -> **Passed** (`5/5` web unit tests passed; `12/12` Next.js pages compiled and type-checked).
  - `cd apps/api && npm run build && npx tsx --test src/progress/progress.service.spec.ts src/interactions/interactions.service.spec.ts src/search/search.service.spec.ts` -> **Passed** (`nest build` exited `0`; `10/10` API tests passed).
  - `node --check server.js` -> **Passed** (root prototype unchanged).


## Step 9 (Fix) — Target-Aware Skill-Gap PostgreSQL Fallback
- **Changes Applied:**
  - Updated [recommendations.service.ts](../apps/api/src/recommendations/recommendations.service.ts) (`getSkillGapRecommendations`) so that when `targetSkills` is supplied and FastAPI is unavailable or returns no ranked items, the PostgreSQL fallback filters for courses covering unacquired target skills, excludes enrolled and archived/unpublished courses, returns only target-relevant unacquired skills in `missingSkills`, sorts by missing target skill count, and formats `reason` as `Builds target skill(s): ...`. Preserved existing fallback behavior when no target is supplied.
  - Added [recommendations.service.spec.ts](../apps/api/src/recommendations/recommendations.service.spec.ts) covering target-aware fallback, empty FastAPI fallback, course exclusions, and no-target fallback.
- **Verification Commands & Results:**
  - `cd apps/api && npm run build` -> **Passed** (`nest build` exited `0`).
  - `cd apps/api && npx tsx --test ...` -> **Blocked** in this environment by an `EPERM` IPC socket error.
  - `cd apps/api && node --import tsx --test src/recommendations/recommendations.service.spec.ts src/progress/progress.service.spec.ts src/interactions/interactions.service.spec.ts src/search/search.service.spec.ts` -> **Passed** (`13/13` API tests passed).
  - `node --check server.js` -> **Passed** (root prototype unchanged).

## Step 10 — Hardening (Analytics, Scheduled Jobs, Containers, QA)
- **Changes Applied:**
  - **Analytics & Impression/Click Tracking:**
    - Added `RECO_IMPRESSION` and `RECO_CLICK` to `LearningEventType` in [schema.prisma](../apps/api/prisma/schema.prisma).
    - Extended [interactions.dto.ts](../apps/api/src/interactions/dto/interactions.dto.ts), [interactions.service.ts](../apps/api/src/interactions/interactions.service.ts), and [interactions.controller.ts](../apps/api/src/interactions/interactions.controller.ts) to accept `RECO_IMPRESSION` and `RECO_CLICK` (with `placement`) and batch `POST /api/v1/interactions/impressions`.
    - Added admin-only [analytics.module.ts](../apps/api/src/analytics/analytics.module.ts), [analytics.controller.ts](../apps/api/src/analytics/analytics.controller.ts), [analytics.service.ts](../apps/api/src/analytics/analytics.service.ts), and [analytics.dto.ts](../apps/api/src/analytics/dto/analytics.dto.ts) (`GET /api/v1/analytics/overview?from=&to=`) aggregating course CTR, enrollment conversion, lesson completion rate, quiz pass rate, and recommendation CTR (overall and by placement) from PostgreSQL without exposing user-level data.
    - Added [reco-impressions.ts](../apps/web/src/lib/reco-impressions.ts), [reco-telemetry.ts](../apps/web/src/lib/reco-telemetry.ts), and [reco-telemetry.test.ts](../apps/web/src/lib/reco-telemetry.test.ts), and wired deduplicated impression capture + click tracking in [course-card.tsx](../apps/web/src/components/course-card.tsx), [page.tsx](../apps/web/src/app/page.tsx), and [courses/[id]/page.tsx](../apps/web/src/app/courses/%5Bid%5D/page.tsx).
  - **Scheduled BullMQ Jobs:**
    - Added `POST /internal/refresh` to [main.py](../apps/reco/app/main.py) (protected by `X-Internal-Service-Key`).
    - Extended [sync-queue.service.ts](../apps/api/src/workers/sync-queue.service.ts) with `maintenance-jobs` worker and idempotent `upsertJobScheduler` registration for `nightly-reco-refresh`, `weekly-email-digest` (documented no-op stub), and `stale-event-purge` (`EVENT_RETENTION_DAYS`, default `90`), using explicit retention settings (`removeOnComplete: { count: 50 }`, `removeOnFail: { count: 100 }`).
  - **Containers & QA:**
    - Added [health.controller.ts](../apps/api/src/health.controller.ts) (`GET /api/v1/health`) and `output: "standalone"` in [next.config.ts](../apps/web/next.config.ts).
    - Added [apps/api/Dockerfile](../apps/api/Dockerfile), [apps/reco/Dockerfile](../apps/reco/Dockerfile), [apps/web/Dockerfile](../apps/web/Dockerfile), root [docker-compose.yml](../docker-compose.yml), and root [.env.example](../.env.example).
    - Added unit tests [analytics.service.spec.ts](../apps/api/src/analytics/analytics.service.spec.ts) and [sync-queue.service.spec.ts](../apps/api/src/workers/sync-queue.service.spec.ts), Playwright E2E flow [playwright.config.ts](../apps/web/playwright.config.ts) + [learner-certificate.spec.ts](../apps/web/e2e/learner-certificate.spec.ts), and [lighthouse.sh](../apps/web/scripts/lighthouse.sh); updated [ARCHITECTURE.md](./ARCHITECTURE.md), [DATA_FLOW.md](./DATA_FLOW.md), and [MODULES.md](./MODULES.md).
- **Verification Commands & Results:**
  - `cd apps/api && npx prisma validate && npm run build && node --import tsx --test src/analytics/analytics.service.spec.ts src/workers/sync-queue.service.spec.ts src/interactions/interactions.service.spec.ts src/recommendations/recommendations.service.spec.ts src/progress/progress.service.spec.ts src/search/search.service.spec.ts` -> **Passed** (`prisma validate` ok; `nest build` exited `0`; `21/21` API tests passed).
  - `cd apps/web && node --test src/lib/search-params.test.ts src/lib/skillgap.test.ts src/lib/reco-telemetry.test.ts && npm run build` -> **Passed** (`6/6` web unit tests passed; `12/12` Next.js pages compiled and type-checked).
  - `cd apps/reco && .venv/bin/python -m unittest discover -s tests -v` -> **Passed** (`10/10` recommender tests passed, including `/internal/refresh` active course count & auth verification).
  - `node --check server.js` -> **Passed** (root prototype unchanged).
  - `docker compose config`, Playwright E2E, and Lighthouse -> **Blocked / Not Run** (`docker compose` plugin is unavailable, and `playwright` browser binaries / `lighthouse` CLI are not installed in this environment).

## Step 10 (Fix) — Validation & Hardening Corrections
- **Changes Applied:**
  - Fixed `/internal/refresh` in [main.py](../apps/reco/app/main.py) to return `len(index.active_ids)` with Python 3.9-compatible `dict[str, Any]` annotation, and added `test_internal_refresh_endpoint_returns_active_course_count` in [test_engine.py](../apps/reco/tests/test_engine.py).
  - Aligned [docker-compose.yml](../docker-compose.yml) and [.env.example](../.env.example) so `INTERNAL_SERVICE_KEY` maps to both `reco` (`INTERNAL_SERVICE_KEY`) and `api` (`RECO_INTERNAL_KEY`), `NODE_ENV`/`APP_ENV` default to `development` with consistent `dev_only_*` defaults (requiring strong `>=16`-char secrets in `production`), and added a one-shot `api-init` service (`prisma db push`, `prisma db seed`, `search:reindex`) that `api` waits on via `service_completed_successfully`.
  - Updated [learner-certificate.spec.ts](../apps/web/e2e/learner-certificate.spec.ts) to submit `WATCH` through `POST /progress/events` with `{ courseId, lessonId, eventType: "WATCH", watchedSeconds }`, and added `@playwright/test` + `test:e2e` to [apps/web/package.json](../apps/web/package.json) and [package-lock.json](../apps/web/package-lock.json).
  - Aligned `courseCtr` in [analytics.service.ts](../apps/api/src/analytics/analytics.service.ts) so both numerator and denominator come from the same tracked course-card population (`RECO_CLICK` / `RECO_IMPRESSION` across `catalog`, `explore`, and recommendation placements), while `recommendationCtr` and `recommendationByPlacement` cover recommendation placements only; wired `catalog`/`explore` tracking in [page.tsx](../apps/web/src/app/page.tsx) and [explore/page.tsx](../apps/web/src/app/explore/page.tsx) and updated [analytics.service.spec.ts](../apps/api/src/analytics/analytics.service.spec.ts), [ARCHITECTURE.md](./ARCHITECTURE.md), and [DATA_FLOW.md](./DATA_FLOW.md).
- **Host Environment Verification (`docker compose` / E2E / Lighthouse):**
  - Removed hardcoded `container_name` entries in [docker-compose.yml](../docker-compose.yml) so Compose project names isolate containers alongside pre-existing local containers, and pinned container healthcheck probes to `127.0.0.1` (resolving an IPv6 `::1` connection-refused failure on `meilisearch`).
  - `docker compose -p morrow-step10 config` -> **Passed** (`compose config ok`; Docker Compose is available on the host outside the sandbox).
  - `POSTGRES_PORT=5434 REDIS_PORT=6380 MEILI_PORT=7701 API_PORT=4001 RECO_PORT=8001 WEB_PORT=3002 CORS_ORIGIN=http://localhost:3002 NEXT_PUBLIC_API_URL=http://localhost:4001/api/v1 docker compose -p morrow-step10 up --build --wait` -> **Passed** (image builds succeeded; after resolving the earlier pre-existing container-name conflict and `meilisearch` `localhost` IPv6 healthcheck issue, `api-init` exited `0` after `prisma db push`, `prisma db seed`, and `search:reindex`, and all 6 services reached `healthy`: `postgres:5434`, `redis:6380`, `meilisearch:7701`, `reco:8001` `{"status":"ok"}`, `api:4001` `{"status":"ok"}`, `web:3002` `HTTP 200`).
  - `cd apps/web && npm ci && npx playwright --version && node --test src/lib/search-params.test.ts src/lib/skillgap.test.ts src/lib/reco-telemetry.test.ts && npm run build` -> **Passed** (`@playwright/test` `1.65.2` installed, `chromium-1255` / `chromium_headless_shell-1255` present in `~/Library/Caches/ms-playwright`, `6/6` web unit tests passed, `12/12` Next.js pages compiled).
  - `POSTGRES_PORT=5434 REDIS_PORT=6380 MEILI_PORT=7701 API_PORT=4001 RECO_PORT=8001 WEB_PORT=3002 CORS_ORIGIN=http://localhost:3002 NEXT_PUBLIC_API_URL=http://localhost:4001/api/v1 docker compose -p morrow-step10 up -d --wait` -> **Passed** (`api-init` exited `0`, all 6 services healthy; `GET http://localhost:4001/api/v1/health` -> `{"status":"ok"}`, `GET http://localhost:8001/health` -> `{"status":"ok"}`, `GET http://localhost:3002/` -> `HTTP 200`).
  - `cd apps/web && E2E_BASE_URL=http://localhost:3002 E2E_API_URL=http://localhost:4001/api/v1 npm run test:e2e` -> **Passed** (`1 passed (996ms)` in [learner-certificate.spec.ts](../apps/web/e2e/learner-certificate.spec.ts) after fixing async button-visibility waits and strict-mode certificate heading selector).
  - `cd apps/web && bash scripts/lighthouse.sh http://localhost:3002` (using `npx lighthouse`) -> **Passed** (`performance: 100`, `accessibility: 95`, `best-practices: 96`, `seo: 100`; report written to [lighthouse-report.json](../apps/web/lighthouse-report.json)).
  - `node --check server.js` -> **Passed** (root prototype unchanged).

## Course Completion & Certificate Persistence Fix
- **Root Cause:** `GET /api/v1/progress/courses/:courseId` (`ProgressService.getCourseProgress`) did not return the issued `Certificate` record, so reloading or revisiting `/learn/[courseId]` after completing a course lost the `Certificate Earned` banner and `View certificate` link in [learn/[courseId]/page.tsx](../apps/web/src/app/learn/%5BcourseId%5D/page.tsx), and switching away from a passed quiz cleared `quizResult` without showing a persistent `Quiz passed` indicator.
- **Changes Applied:**
  - Updated [progress.service.ts](../apps/api/src/progress/progress.service.ts) (`getCourseProgress`) to fetch and return `certificate` (`prisma.certificate.findUnique({ where: { userId_courseId: { userId, courseId } } })`).
  - Updated [learn/[courseId]/page.tsx](../apps/web/src/app/learn/%5BcourseId%5D/page.tsx) to hydrate `certificate` from `loadProgress()`, display `Completed` in the progress header when `status === 'COMPLETED'`, and display a persistent `Quiz passed ✓` badge when `currentLessonProgress?.quizPassed` is true.
  - Added a unit test in [progress.service.spec.ts](../apps/api/src/progress/progress.service.spec.ts) (`getCourseProgress returns issued certificate when course is completed`) and updated [learner-certificate.spec.ts](../apps/web/e2e/learner-certificate.spec.ts) to verify `/learn/c1` reload persistence before navigating to `/certificates/[id]`.
- **Verification Commands & Results:**
  - `cd apps/api && npm run build && node --import tsx --test src/progress/progress.service.spec.ts src/analytics/analytics.service.spec.ts src/workers/sync-queue.service.spec.ts src/interactions/interactions.service.spec.ts src/recommendations/recommendations.service.spec.ts src/search/search.service.spec.ts` -> **Passed** (`nest build` exited `0`; `22/22` API tests passed).
  - `cd apps/web && node --test src/lib/search-params.test.ts src/lib/skillgap.test.ts src/lib/reco-telemetry.test.ts && npm run build` -> **Passed** (`6/6` web unit tests passed; `12/12` Next.js pages compiled).
  - `POSTGRES_PORT=5434 REDIS_PORT=6380 MEILI_PORT=7701 API_PORT=4001 RECO_PORT=8001 WEB_PORT=3002 CORS_ORIGIN=http://localhost:3002 NEXT_PUBLIC_API_URL=http://localhost:4001/api/v1 docker compose -p morrow-step10 up -d --build --wait api web` -> **Passed** (`api` and `web` rebuilt and healthy).
  - `cd apps/web && E2E_LEARNER_EMAIL=u4@morrow.local E2E_BASE_URL=http://localhost:3002 E2E_API_URL=http://localhost:4001/api/v1 npm run test:e2e` (normal host environment) -> **Passed** (`1 passed (1.6s)` against fresh un-enrolled learner `u4@morrow.local`).
  - Sandboxed Playwright rerun -> **Blocked** (macOS Chromium launch failed before test start with `Mach port Permission denied (1100)` inside sandbox; kept distinct from the passing host-environment run above).
  - `docker compose -p morrow-step10 ps` + health probes -> **Passed** (all 6 services `healthy`; `GET http://localhost:4001/api/v1/health` -> `{"status":"ok"}`, `GET http://localhost:8001/health` -> `{"status":"ok"}`, `GET http://localhost:3002/` -> `HTTP 200`).
  - `node --check server.js` -> **Passed** (root prototype unchanged).

## Seeded Video Duration & Threshold Parity Fix
- **Root Cause:** All 8 seeded video lessons (`c1-l1` through `c8-l1`) in [seed.ts](../apps/api/prisma/seed.ts) used `flower.mp4` (actual MP4 duration `5.055s`) with `durationSeconds: 420` and an empty `update: {}` upsert block, causing the UI and server-side 90% watch rule (`Math.ceil(420 * 0.9) = 378s`) to require 378 seconds for a 5-second video.
- **Changes Applied:**
  - Updated [seed.ts](../apps/api/prisma/seed.ts) idempotently (`update` and `create`) to set `durationSeconds: 5` on all 8 seeded video lessons (`c1-l1` through `c8-l1`).
  - Extracted shared `computeRequiredVideoSeconds` (`Math.ceil(durationSeconds * 0.9)`) in [course-completion.util.ts](../apps/api/src/progress/course-completion.util.ts) (used by [progress.service.ts](../apps/api/src/progress/progress.service.ts)) and [video-progress.ts](../apps/web/src/lib/video-progress.ts) (used by [learn/[courseId]/page.tsx](../apps/web/src/app/learn/%5BcourseId%5D/page.tsx)), and added `roundOnEnd: true` in `onEnded` so watching a 5.055s clip to completion sends `5s` instead of truncating a sub-second fraction.
  - Added [video-progress.test.ts](../apps/web/src/lib/video-progress.test.ts) verifying UI and API threshold parity across durations `[0, 5, 10, 11, 60, 420]`, and updated [learner-certificate.spec.ts](../apps/web/e2e/learner-certificate.spec.ts) to use `watchedSeconds: 5`.
- **Verification Commands & Results:**
  - `cd apps/api && npm run build && node --import tsx --test src/progress/progress.service.spec.ts src/analytics/analytics.service.spec.ts src/workers/sync-queue.service.spec.ts src/interactions/interactions.service.spec.ts src/recommendations/recommendations.service.spec.ts src/search/search.service.spec.ts` -> **Passed** (`nest build` exited `0`; `22/22` API tests passed).
  - `cd apps/web && node --test src/lib/search-params.test.ts src/lib/skillgap.test.ts src/lib/reco-telemetry.test.ts src/lib/video-progress.test.ts && npm run build` -> **Passed** (`7/7` web unit tests passed; `12/12` Next.js pages compiled).
  - `POSTGRES_PORT=5434 REDIS_PORT=6380 MEILI_PORT=7701 API_PORT=4001 RECO_PORT=8001 WEB_PORT=3002 CORS_ORIGIN=http://localhost:3002 NEXT_PUBLIC_API_URL=http://localhost:4001/api/v1 docker compose -p morrow-step10 up -d --build --wait api web && docker exec morrow-step10-api-1 npx prisma db seed` -> **Passed** (`api` and `web` rebuilt and healthy; database idempotently re-seeded).
  - `cd apps/web && E2E_LEARNER_EMAIL=u5@morrow.local E2E_BASE_URL=http://localhost:3002 E2E_API_URL=http://localhost:4001/api/v1 npm run test:e2e` -> **Passed** (`1 passed (1.4s)`).
  - Browser `<video>` playback check on `/learn/c2` (`u5@morrow.local`): **Passed** (`Watch 90% (0s / 5s) to complete` displayed; playing the `5.055s` video to `ended` automatically transitioned the lesson to `Lesson completed ✓`).
  - `node --check server.js` -> **Passed** (root prototype unchanged).

