# Morrow Learning Platform — Architecture & Implementation Plan

> **Status:** Step 1 (Architecture & Scaffolding)  
> **Scope:** Target system architecture, service contracts, data model, Redis/Meilisearch/Recommender integration, migration plan from the existing prototype, setup commands, and acceptance criteria.

---

## 1. Current Prototype Assessment & Migration Strategy

### 1.1 What Exists Today
The repository currently contains a working single-process vanilla prototype:
- [package.json](../package.json): `morrow-learning-platform` (`node server.js`, Node `>=18`).
- [server.js](../server.js): Zero-dependency Node `http` server serving static assets and four JSON endpoints:
  - `GET /api/courses` — returns 8 hardcoded courses and the `demo` user state.
  - `GET /api/recommendations` — computes a hybrid score (`0.48 * content + 0.30 * collaborative + 0.22 * skillGap`) against 5 hardcoded peer profiles (`u1`–`u5`).
  - `POST /api/enroll` — appends a `courseId` to `user.enrolled` and persists to `data.json`.
  - `POST /api/activity` — records `watch`, `complete`, and `skill` events into `data.json`.
- [index.html](../index.html), [styles.css](../styles.css), [app.js](../app.js): Vanilla SPA with the Morrow editorial design system, sidebar navigation (`Home`, `My learning`, `Explore`), recommendation tabs (`Recommended for you`, `Because you watched`, `Build a skill`), course detail modal, lesson player modal, and inline quiz check.

### 1.2 Reuse vs. Replace Decisions
| Prototype Asset | Decision | Rationale |
| --- | --- | --- |
| Root files (`index.html`, `styles.css`, `app.js`, `server.js`, `package.json`) | **Preserve until Phase 5 cutover** | Keeps `npm start` working as a visual & behavioral baseline while the target monorepo is built under `/apps` and `/infra`. |
| Design tokens, palette (`#f8f8f5`), typography (`DM Sans`, `Manrope`), editorial copy | **Reuse** | Port into `/apps/web` Tailwind theme and shared UI components. |
| 8 courses & 5 peer profiles in `server.js` | **Reuse as seed data** | Migrate into `/infra/seed/` to populate PostgreSQL (via Prisma), Meilisearch, and `/apps/reco` baseline fixtures. |
| Hybrid scoring weights (`0.48` content, `0.30` peer, `0.22` skill gap) | **Reuse & evolve** | Port as the initial baseline in `/apps/reco`, then upgrade to TF-IDF/embedding similarity + implicit-feedback collaborative filtering. |
| `data.json` file persistence & single-user `demo` model | **Replace** | Replaced by PostgreSQL + Prisma + JWT/RBAC + Redis sessions. |

---

## 2. Target System Architecture

### 2.1 Repository Layout
```text
.
├── apps/
│   ├── web/          # Next.js (App Router), React, TypeScript, Tailwind CSS
│   ├── api/          # NestJS, TypeScript, Prisma, PostgreSQL, BullMQ, JWT/RBAC
│   └── reco/         # FastAPI, Python 3.11+, hybrid content + collaborative recommender
├── infra/
│   ├── docker-compose.yml
│   ├── meilisearch/  # Index settings & bootstrap scripts
│   └── seed/         # Seed data & setup scripts (ported from prototype)
├── docs/
│   └── ARCHITECTURE.md
├── index.html        # Existing prototype (preserved until cutover)
├── app.js            # Existing prototype (preserved until cutover)
├── styles.css        # Existing prototype (preserved until cutover)
├── server.js         # Existing prototype (preserved until cutover)
└── package.json      # Existing prototype manifest
```

### 2.2 High-Level Component Diagram
```mermaid
flowchart LR
    Browser["Browser / Client"] --> Web["apps/web (Next.js + Tailwind)"]
    Web -->|"REST + JWT"| API["apps/api (NestJS LMS Core)"]
    API -->|"Prisma ORM"| PG[("PostgreSQL")]
    API -->|"Sessions, Cache, BullMQ"| Redis[("Redis")]
    API -->|"Search & Indexing"| Meili[("Meilisearch")]
    API -->|"Internal HTTP + X-Internal-Service-Key"| Reco["apps/reco (FastAPI)"]
    Reco -->|"Feature/Score Cache"| Redis
    Reco -.->|"Read-only / Snapshot Sync"| PG
```

---

## 3. Capabilities & Service Ownership

| Capability | Primary Owner | Supporting Services |
| --- | --- | --- |
| Authentication & Roles (`STUDENT`, `INSTRUCTOR`, `ADMIN`) | `apps/api` (`/auth`) | Redis (refresh token store, rate limits), PostgreSQL |
| Course Catalog & Instructor Management | `apps/api` (`/courses`) | PostgreSQL, BullMQ -> Meilisearch |
| Search & Faceted Filtering | `apps/api` (`/search`) | Meilisearch, Redis (hot query cache) |
| Enrollments | `apps/api` (`/enrollments`) | PostgreSQL, BullMQ -> `apps/reco` |
| Video/Text Lessons & Quizzes | `apps/api` (`/lessons`) | PostgreSQL, Object Storage / CDN URLs |
| Progress Tracking & Certificates | `apps/api` (`/progress`) | PostgreSQL, BullMQ (`certificate-issue`, `reco-sync`) |
| Wishlists | `apps/api` (`/courses/:id/wishlist`) | PostgreSQL |
| Ratings & Reviews | `apps/api` (`/ratings`) | PostgreSQL, BullMQ -> Meilisearch (avgRating sync) |
| Personalized, Similar & Skill-Gap Recommendations | `apps/reco` (`/recommend/*`) | `apps/api` (proxy/hydration), Redis (cache), PostgreSQL |
| Analytics & Funnel Telemetry | `apps/api` (`/analytics/overview`, `/interactions`) | PostgreSQL (`LearningEvent`, `Enrollment`, `LessonProgress`, `QuizAttempt`) |
| Background & Scheduled Jobs | `apps/api` (`WorkersModule` / BullMQ) | Redis, Meilisearch, `apps/reco` (`/internal/refresh`), PostgreSQL |

---

## 4. API Service Contracts

All public client traffic enters through `apps/api` (base URL e.g. `/api/v1`). `apps/reco` exposes internal endpoints consumed by `apps/api` over the private network.

### 4.1 Authentication (`/auth` — `apps/api`)
- `POST /auth/register` — Public. Body: `{ name, email, password, role?: "STUDENT" | "INSTRUCTOR", interests?: string[] }`. Returns `201 { user, accessToken, refreshToken }`.
- `POST /auth/login` — Public. Body: `{ email, password }`. Returns `200 { user, accessToken, refreshToken }`.
- `POST /auth/refresh` — Public (with valid refresh token). Rotates refresh token in Redis. Returns `200 { accessToken, refreshToken }`.
- `POST /auth/logout` — Authenticated. Revokes refresh token in Redis. Returns `204`.
- `GET /auth/me` — Authenticated. Returns current user profile, role, and acquired skills.

### 4.2 Courses & Wishlists (`/courses` — `apps/api`)
- `GET /courses` — Public. Paginated published courses (`?page=&limit=&category=&level=`).
- `GET /courses/manage` — `INSTRUCTOR` or `ADMIN`. Lists all managed courses (published, drafts, and archived) owned by the instructor, or all courses for `ADMIN`.
- `GET /courses/:id` — Public (enriched with enrollment/wishlist state if authenticated). Returns course metadata, modules/lesson outline, instructor, and rating summary.
- `POST /courses` — `INSTRUCTOR` or `ADMIN`. Creates draft course and enqueues `search-sync` on publish.
- `PATCH /courses/:id` — `INSTRUCTOR` (owner) or `ADMIN`. Updates course metadata; setting `isPublished: true` restores an archived course (`archivedAt = null`); re-syncs Meilisearch.
- `DELETE /courses/:id` — `ADMIN` (or owner if unpublished). Archives/unpublishes the course (`isPublished = false`, sets `archivedAt`), hiding it from public catalog/wishlists and blocking new enrollments while allowing already-enrolled learners, owners, and admins to continue viewing course details and accessing lessons; preserves enrollments, progress, ratings, certificates, and learning events; removes from Meilisearch.
- `GET /courses/wishlist` — Authenticated. Lists user's saved courses.
- `POST /courses/:id/wishlist` — Authenticated. Adds course to wishlist (`201`).
- `DELETE /courses/:id/wishlist` — Authenticated. Removes course from wishlist (`204`) and sends a transport-only `WISHLIST_REMOVE` event to `apps/reco` via `reco-sync`; the persisted `WishlistItem` table remains the source of truth.

### 4.3 Enrollments (`/enrollments` — `apps/api`)
- `POST /enrollments` — Authenticated (`STUDENT`+). Body: `{ courseId }`. Idempotent enrollment creation; emits `ENROLL` learning event.
- `GET /enrollments/me` — Authenticated. Lists user's active and completed enrollments with computed progress percentage.
- `GET /enrollments/:courseId` — Authenticated. Returns enrollment status for a specific course.

### 4.4 Lessons & Quizzes (`/lessons` — `apps/api`)
- `GET /courses/:courseId/lessons` — Public preview metadata; full `videoUrl`/`contentMarkdown` gated to enrolled users or course instructor/admin.
- `GET /lessons/:id` — Enrolled `STUDENT`, owning `INSTRUCTOR`, or `ADMIN`. Returns lesson content (video/text) and attached quiz questions (without correct-answer flags).
- `POST /courses/:courseId/lessons` — `INSTRUCTOR` (owner) or `ADMIN`. Creates video or text lesson and optional quiz.
- `PATCH /lessons/:id` — `INSTRUCTOR` (owner) or `ADMIN`. Updates lesson content/order.
- `POST /lessons/:id/quiz/submit` — Enrolled `STUDENT`. Body: `{ answers: [{ questionId, optionId }] }`. Grades quiz, records `QuizAttempt`, awards mapped `Skill` on pass, and emits `QUIZ_PASS` event.

### 4.5 Progress & Certificates (`/progress` — `apps/api`)
- `GET /progress/me` — Authenticated. Aggregated weekly learning minutes, active courses, and earned skills.
- `GET /progress/courses/:courseId` — Enrolled `STUDENT`. Per-lesson completion & playback position.
- `POST /progress/events` — Enrolled `STUDENT`. Body: `{ courseId, lessonId?, eventType: "WATCH" | "COMPLETE", watchedSeconds? }` where `watchedSeconds` is the **watch-time delta in seconds** for this event interval (incremented onto `LessonProgress.watchedSeconds` and stored as `watchedSecondsDelta` in `LearningEvent.metadata` for weekly aggregation). Recalculates course completion and triggers certificate issuance + `reco-sync` when 100% complete.
- `GET /progress/certificates` — Authenticated. Lists earned certificates.
- `GET /progress/certificates/:id` — Authenticated (or public verification by serial). Returns certificate details & verification metadata.

### 4.6 Ratings (`/ratings` — `apps/api`)
- `GET /courses/:courseId/ratings` — Public. Paginated course reviews and rating distribution.
- `POST /courses/:courseId/ratings` — Enrolled `STUDENT`. Body: `{ score: 1..5, review?: string }`. Upserts rating, recalculates `Course.avgRating` & `ratingCount`, enqueues Meilisearch update.
- `PATCH /ratings/:id` — Rating author. Updates score/review.
- `DELETE /ratings/:id` — Rating author or `ADMIN`. Deletes rating and recalculates aggregates.

### 4.7 Search (`/search` — `apps/api` -> Meilisearch)
- `GET /search` — Public. Query params: `q`, `category`, `level`, `skills` (comma-separated), `tags` (comma-separated), `minRating`, `sort` (`relevance | rating | popular | newest`), `page`, `limit`.
- Returns `{ hits, totalHits, facets: { category, level, skills, tags }, processingTimeMs }`.

### 4.8 Recommendations (`/recommend/*` — `apps/reco`, proxied by `apps/api`)
`apps/api` exposes authenticated endpoints under `/recommendations/*` that call `apps/reco` with `X-Internal-Service-Key` and hydrate returned `courseId`s with full course objects:
- `POST /recommend/user` (owned by `apps/reco`):
  - Input: `{ userId, interests: string[], skills: string[], enrolledCourseIds: string[], watchedCourseIds: string[], limit?: number }`
  - Output: `{ items: [{ courseId, score, contentScore, collaborativeScore, skillGapScore, reason }], method: "hybrid" }`
- `POST /recommend/similar` (owned by `apps/reco`):
  - Input: `{ courseId, excludeCourseIds?: string[], limit?: number }`
  - Output: `{ items: [{ courseId, score, reason }] }` (content + co-enrollment similarity)
- `POST /recommend/skillgap` (owned by `apps/reco`):
  - Input: `{ userId, currentSkills: string[], targetRoleOrSkills?: string[], enrolledCourseIds?: string[], limit?: number }`
  - Output: `{ items: [{ courseId, score, missingSkills: string[], reason }] }`

---

## 5. High-Level Data Model (PostgreSQL + Prisma)

- **Identity & Skills:**
  - `User` (`id`, `email` unique, `passwordHash`, `name`, `role`, `interests[]`, `createdAt`)
  - `Skill` (`id`, `slug` unique, `name`) & `UserSkill` (`userId`, `skillId`, `source`: `QUIZ | COURSE | MANUAL`, `acquiredAt`)
- **Catalog:**
  - `Course` (`id`, `slug` unique, `title`, `description`, `category`, `level`, `durationMinutes`, `coverColor`, `coverImage`, `instructorId` -> `User`, `avgRating`, `ratingCount`, `enrollmentCount`, `isPublished`, `createdAt`, `updatedAt`)
  - `CourseTag` (`courseId`, `tag`) & `CourseSkill` (`courseId`, `skillId`)
  - `Module` (`id`, `courseId`, `title`, `order`)
  - `Lesson` (`id`, `moduleId`, `title`, `order`, `type`: `VIDEO | TEXT`, `videoUrl`, `contentMarkdown`, `durationSeconds`)
  - `Quiz` (`id`, `lessonId` unique, `passScore`) -> `QuizQuestion` (`id`, `quizId`, `prompt`, `options` JSONB, `correctOptionId`, `skillId`)
- **Learning & Engagement:**
  - `Enrollment` (`id`, `userId`, `courseId`, `status`: `ACTIVE | COMPLETED`, `enrolledAt`, `completedAt`) — unique `(userId, courseId)`
  - `LessonProgress` (`id`, `enrollmentId`, `lessonId`, `watchedSeconds`, `completed`, `updatedAt`) — unique `(enrollmentId, lessonId)`
  - `QuizAttempt` (`id`, `userId`, `quizId`, `score`, `passed`, `answers` JSONB, `createdAt`)
  - `Certificate` (`id`, `userId`, `courseId`, `serialNumber` unique, `issuedAt`)
  - `WishlistItem` (`userId`, `courseId`, `createdAt`) — composite PK
  - `Rating` (`id`, `userId`, `courseId`, `score`, `review`, `createdAt`) — unique `(userId, courseId)`
  - `LearningEvent` (`id`, `userId`, `courseId`, `lessonId?`, `eventType`, `metadata` JSONB, `createdAt`)

---

## 6. Recommender, Event Pipeline, Redis & Meilisearch Integration

### 6.1 How `apps/api` Calls `apps/reco`
1. Client requests `GET /api/v1/recommendations/user` (or `/similar/:courseId`, `/skillgap`) from `apps/api`.
2. `apps/api` checks Redis cache (`reco:user:{userId}` etc., TTL 5–15 min).
3. On cache miss, `apps/api` loads the user's lightweight profile (`interests`, `skills`, `enrolledCourseIds`, `watchedCourseIds`) and sends a `POST /recommend/user` request to `apps/reco` with a strict timeout (e.g., `600ms`) and `X-Internal-Service-Key`.
4. `apps/reco` computes hybrid scores (content similarity on tags/skills/description + user-user/item-item collaborative signals + skill-gap coverage) and returns ranked `courseId`s with human-readable `reason` strings.
5. `apps/api` hydrates the `courseId`s from PostgreSQL/Redis and caches the response.
6. **Resilience:** If `apps/reco` times out or returns 5xx, `apps/api` serves stale Redis cache if available or falls back to PostgreSQL top-rated/most-enrolled courses (excluding already enrolled courses).

### 6.2 How Events & Activity Feed Recommendations
1. Every meaningful user action (`VIEW`, `WATCH`, `COMPLETE`, `QUIZ_PASS`, `ENROLL`, `RATE`, `WISHLIST`) is persisted by `apps/api` into `LearningEvent`.
2. `apps/api` enqueues a job on the Redis BullMQ `reco-sync` queue.
3. The worker invalidates `reco:user:{userId}` in Redis and pushes the interaction batch to `apps/reco` (`POST /internal/events`) so collaborative interaction matrices and user skill vectors stay fresh without blocking user requests.

### 6.3 Redis & Meilisearch Roles
- **Redis:**
  - *Sessions & Auth:* Refresh token allowlist (`auth:refresh:{jti}`), logout revocation, API rate limiting.
  - *Caching:* `course:{id}`, `reco:user:{userId}`, `reco:similar:{courseId}`, `reco:skillgap:{userId}`.
  - *Background Queues (BullMQ):* `search-sync` (Meilisearch indexing), `reco-sync` (event ingestion), `certificate-issue` (certificate generation on 100% completion).
- **Meilisearch:**
  - Hosts the `courses` index (`isPublished = true` documents).
  - Searchable: `title`, `description`, `category`, `tags`, `skills`, `instructorName`.
  - Filterable: `category`, `level`, `skills`, `tags`, `avgRating`.
  - Sortable: `avgRating`, `enrollmentCount`, `durationMinutes`, `createdAt`.

---

## 7. Setup Commands & Environment Templates

### 7.1 Prerequisites
- Node.js `>= 20` and `npm`
- Python `>= 3.11`
- Docker & Docker Compose (for PostgreSQL 16, Redis 7, Meilisearch v1.x)

### 7.2 Local Development Commands
```bash
# 1. Start infrastructure (PostgreSQL, Redis, Meilisearch)
docker compose -f infra/docker-compose.yml up -d

# 2. Configure environment files (copy templates and fill local values)
cp infra/.env.example infra/.env
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
cp apps/reco/.env.example apps/reco/.env

# 3. Bootstrap API (install, generate Prisma client, migrate, seed, reindex search)
# Note: `npm run search:reindex` loads `apps/api/.env` (requires DATABASE_URL, MEILI_HOST, MEILI_MASTER_KEY)
cd apps/api && npm install && npx prisma migrate dev && npx prisma db seed && npm run search:reindex

# 4. Bootstrap Recommender
cd ../reco && python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt

# 5. Bootstrap Web
cd ../web && npm install

# 6. Run services in separate terminals
# Terminal A (API):   cd apps/api && npm run start:dev
# Terminal B (Reco):  cd apps/reco && uvicorn app.main:app --reload --port 8000
# Terminal C (Web):   cd apps/web && npm run dev
```

### 7.3 Environment Variable Templates (No Secrets)
Templates are scaffolded at:
- [infra/.env.example](../infra/.env.example)
- [apps/api/.env.example](../apps/api/.env.example)
- [apps/web/.env.example](../apps/web/.env.example)
- [apps/reco/.env.example](../apps/reco/.env.example)

---

## 8. Phased Migration Plan

1. **Phase 0 — Architecture & Scaffolding (Current Step):** Document architecture, contracts, data model, and scaffold `/apps/{web,api,reco}` and `/infra` configs while keeping the existing prototype intact.
2. **Phase 1 — Infrastructure, Schema & Seed:** Bring up Docker Compose (`postgres`, `redis`, `meilisearch`), author `prisma/schema.prisma`, configure Meilisearch index settings, and migrate the 8 prototype courses + 5 peer profiles into `/infra/seed/`.
3. **Phase 2 — Core LMS API (`/apps/api`):** Implement JWT auth + RBAC (`STUDENT`, `INSTRUCTOR`, `ADMIN`), `/courses`, `/enrollments`, `/lessons`, `/progress`, `/ratings`, `/courses/:id/wishlist`, and `/progress/certificates`.
4. **Phase 3 — Search & Hybrid Recommender (`/apps/reco` + Meilisearch + Redis):** Implement BullMQ `search-sync` and `reco-sync` workers, `/search`, and FastAPI `/recommend/user`, `/recommend/similar`, `/recommend/skillgap` with Redis caching and fallback.
5. **Phase 4 — Next.js Frontend (`/apps/web`):** Port Morrow's design system and user flows (Home, My Learning, Explore/Search, Course Detail, Video/Text Lesson Player, Quizzes, Certificates, Wishlist, Ratings, Instructor/Admin studio).
6. **Phase 5 — Verification & Cutover:** Run integration/E2E tests against acceptance criteria, then archive or remove root prototype files (`server.js`, `index.html`, `app.js`, `styles.css`).

---

## 9. Concrete Acceptance Criteria

- **Auth & RBAC:** Users can register, log in, refresh tokens, and log out; `STUDENT` cannot access `INSTRUCTOR`/`ADMIN` mutation routes (`403 Forbidden`); revoked refresh tokens are rejected (`401`).
- **Catalog & Search:** `GET /search` filters by `category`, `level`, `skills` (comma-separated OR), `tags` (comma-separated OR), and `minRating` while excluding archived/unpublished courses, sorts by `rating` or `popular`, and returns results in `< 100ms` locally from Meilisearch.
- **Enrollments, Lessons & Quizzes:** Enrolled students can view video/text lessons, submit quiz answers, receive graded feedback, and earn mapped skills on passing.
- **Progress & Certificates:** Completing all lessons in a course updates enrollment status to `COMPLETED` and generates a verifiable `Certificate` record via BullMQ.
- **Wishlists & Ratings:** Authenticated users can toggle wishlists; enrolled students can submit 1–5 star ratings that update `Course.avgRating` and sync to Meilisearch.
- **Recommendations:** `/recommend/user`, `/recommend/similar`, and `/recommend/skillgap` return ranked courses with explanations (`reason`); if `apps/reco` is stopped, `apps/api` gracefully falls back without returning `500`.
- **Analytics & Hardening (Step 10):** Admin-only `GET /api/v1/analytics/overview` aggregates course CTR (tracked course-card `RECO_CLICK` / `RECO_IMPRESSION` across all placements), enrollment conversion, lesson completion rate, quiz pass rate, and recommendation CTR (attributed by recommendation placement) from PostgreSQL with date-range filters and no user-level data; BullMQ registers idempotent scheduled jobs (`nightly-reco-refresh`, `weekly-email-digest` stub, `stale-event-purge`); production Dockerfiles and root `docker-compose.yml` orchestrate all services with health checks, an `api-init` schema/seed/reindex job, and aligned `INTERNAL_SERVICE_KEY` / `NODE_ENV` / `APP_ENV` configuration (local-demo defaults in `.env.example`, strict secret validation when `NODE_ENV=production` / `APP_ENV=production`).
- **Prototype Preservation (Step 1):** Existing root prototype continues to run via `npm start` without errors until Phase 5 cutover.
