# Morrow LMS

Morrow is a full-stack Learning Management System (LMS) and hybrid course recommendation platform. It combines structured course authoring, faceted full-text search, personalized and skill-gap recommendations, server-enforced video progress and quiz-gated certificates, and admin funnel analytics.

## Executive Summary

Morrow is designed for organizations and learning platforms that want measurable learner outcomes alongside personalized course discovery:

- **Personalized Discovery:** Learners receive hybrid recommendations ("Recommended for you", "Because you watched...", "Similar courses", and "Build a skill" skill-gap pathways) powered by content similarity, collaborative interaction signals, and target-skill matching.
- **Verified Learning Outcomes:** Video lessons enforce a server-side 90% watch-time rule, attached quizzes isolate answer keys from learner payloads and require a passing attempt before course completion, and completed courses issue verifiable serial-numbered certificates.
- **Operational Readiness:** Background workers handle search indexing, recommender synchronization, nightly index refreshes, and configurable stale-event purging. Admin-only analytics report course CTR, enrollment conversion, lesson completion rate, quiz pass rate, and placement-level recommendation CTR without exposing user-level data.

## System Architecture

Morrow runs as a multi-service architecture orchestrated via Docker Compose:

| Service | Technology | Responsibility | Default Port |
| --- | --- | --- | --- |
| `web` | Next.js 15, React 19, TypeScript, Tailwind CSS | Learner, Instructor/Admin Studio, Explore, Profile, and Player UI | `3001` |
| `api` | NestJS 11, TypeScript, Prisma ORM | Auth/RBAC, LMS domain endpoints, search/reco orchestration, analytics, BullMQ workers | `4000` |
| `reco` | FastAPI, Python, scikit-learn, NumPy | Hybrid recommender (TF-IDF + item co-occurrence + skill-gap ranking) | `8000` |
| `postgres` | PostgreSQL 16 | Primary relational data store (users, courses, progress, quizzes, certificates, events) | `5432` |
| `redis` | Redis 7 | Refresh-token rotation (`GETDEL`), recommendation cache, BullMQ job queues | `6379` |
| `meilisearch` | Meilisearch v1.11 | Faceted course search (`q`, `category`, `level`, `skills`, `tags`, `minRating`, `sort`) | `7700` |

## Core Capabilities

1. **Authentication and Role-Based Access Control (RBAC)**
   - JWT access tokens and Redis-rotated refresh tokens (`GETDEL` single-use rotation).
   - Roles: `STUDENT`, `INSTRUCTOR`, and `ADMIN`.
   - Production startup enforces non-placeholder `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `INTERNAL_SERVICE_KEY` values (`>= 16` characters).

2. **Course Catalog, Studio, and Faceted Search**
   - Instructors and admins manage courses, modules, lessons (`VIDEO` and `TEXT`), and quizzes in `/studio`.
   - Soft-archiving hides courses from public search/catalog while preserving existing enrollments, progress, and certificates.
   - Meilisearch indexes active published courses with automatic PostgreSQL fallback if Meilisearch is unavailable.

3. **Hybrid Recommender (`apps/reco`)**
   - Combines TF-IDF content vectors (title, description, tags, skills), item-item co-occurrence from learner interactions (`ENROLL`, `WATCH`, `COMPLETE`, `WISHLIST`, `VIEW`), and skill-gap coverage.
   - Caches the derived TF-IDF and co-occurrence index in memory and invalidates automatically when catalog or interaction fingerprints change.
   - Gracefully falls back to PostgreSQL in `apps/api` if the recommender service is unreachable.

4. **90% Watch Rule, Quizzes, and Certificates**
   - Video watch intervals are tracked via `POST /api/v1/progress/events` and validated server-side against `Lesson.durationSeconds`.
   - When a lesson has a quiz, learners must both complete the lesson and pass the quiz before the course is marked `COMPLETED` and a `Certificate` is issued.

5. **Analytics and Scheduled Maintenance Jobs**
   - Admin-only `GET /api/v1/analytics/overview` aggregates `courseCtr`, `enrollmentConversion`, `lessonCompletionRate`, `quizPassRate`, and `recommendationCtr` (overall and per placement) with date-range filters (`from`, `to`).
   - BullMQ `maintenance-jobs` registers idempotent repeat jobs for nightly recommender refresh (`nightly-reco-refresh`), weekly email digest stub (`weekly-email-digest`), and configurable stale-event purge (`stale-event-purge`, `EVENT_RETENTION_DAYS`).

## Screenshots

Screenshots can be placed inside the [images/](images/) directory using the filenames below:

![Home Personalized Feed](images/home-feed.png)
![Explore and Faceted Search](images/explore-search.png)
![Course Player and Quiz](images/course-player.png)
![Instructor Studio](images/instructor-studio.png)

## Quick Start (Docker Compose)

1. Copy the root environment template and review values:

```bash
cp .env.example .env
```

2. Build and start all services (PostgreSQL, Redis, Meilisearch, `reco`, one-shot `api-init` schema/seed/reindex job, `api`, and `web`):

```bash
docker compose up --build --wait
```

3. Open the application:
   - Web App: `http://localhost:3001`
   - API Health: `http://localhost:4000/api/v1/health`
   - Recommender Health: `http://localhost:8000/health`

Note: `.env.example` ships with `NODE_ENV=development` and `APP_ENV=development` so local evaluation runs immediately. For production deployments, set `NODE_ENV=production`, `APP_ENV=production`, and replace all placeholder secrets with strong random values.

If ports `5432`, `6379`, `7700`, `8000`, `4000`, or `3001` are already in use on your machine, override `POSTGRES_PORT`, `REDIS_PORT`, `MEILI_PORT`, `RECO_PORT`, `API_PORT`, `WEB_PORT`, `CORS_ORIGIN`, and `NEXT_PUBLIC_API_URL` in `.env` or inline.

## Seeded Demo Accounts

The database seed (`apps/api/prisma/seed.ts`) creates 8 courses, 6 instructors, 6 learner accounts, and 1 admin account with default password `morrow-dev-seed-password` (override via `SEED_DEFAULT_PASSWORD`):

- **Learner:** `demo@morrow.local` (or `u1@morrow.local` through `u5@morrow.local`)
- **Instructor:** `mina@morrow.local`
- **Admin:** `admin@morrow.local`

## Local Development (Without Full Compose)

```bash
# 1. Start infrastructure only (PostgreSQL, Redis, Meilisearch)
docker compose -f infra/docker-compose.yml up -d

# 2. API setup and start
cd apps/api
cp .env.example .env
npm ci
npx prisma db push
npx prisma db seed
npm run search:reindex
npm run start:dev

# 3. Recommender setup and start (separate terminal)
cd apps/reco
cp .env.example .env
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# 4. Web setup and start (separate terminal)
cd apps/web
cp .env.example .env
npm ci
npm run dev
```

## Testing and Quality Assurance

- **API Schema, Build, and Unit Tests:**

```bash
cd apps/api
npx prisma validate
npm run build
node --import tsx --test \
  src/analytics/analytics.service.spec.ts \
  src/workers/sync-queue.service.spec.ts \
  src/interactions/interactions.service.spec.ts \
  src/recommendations/recommendations.service.spec.ts \
  src/progress/progress.service.spec.ts \
  src/search/search.service.spec.ts
```

- **Web Unit Tests and Production Build:**

```bash
cd apps/web
node --test src/lib/search-params.test.ts src/lib/skillgap.test.ts src/lib/reco-telemetry.test.ts
npm run build
```

- **Recommender Unit Tests:**

```bash
cd apps/reco
.venv/bin/python -m unittest discover -s tests -v
```

- **Playwright End-to-End Flow** (against running stack):

```bash
cd apps/web
npx playwright install chromium
npm run test:e2e
```

- **Lighthouse Audit:**

```bash
cd apps/web
bash scripts/lighthouse.sh http://localhost:3001
```

## Repository Structure

```text
.
├── apps/
│   ├── api/                 # NestJS backend, Prisma schema, BullMQ workers, Dockerfile
│   ├── reco/                # FastAPI hybrid recommender, scikit-learn engine, Dockerfile
│   └── web/                 # Next.js frontend, Playwright E2E, Lighthouse script, Dockerfile
├── docs/
│   ├── ARCHITECTURE.md      # System design, service contracts, acceptance criteria
│   ├── DATA_FLOW.md         # Request flows, BullMQ pipelines, analytics definitions
│   ├── EXECUTION_LOG.md     # Milestone implementation and verification log
│   ├── MODULES.md           # Internal module responsibilities
│   └── RECOMMENDER_MODEL.md # Hybrid recommender scoring and caching details
├── images/                  # Screenshots and visual assets for README
├── infra/                   # Local infra Compose, Meilisearch settings, seed helpers
├── .env.example             # Root Docker Compose environment template
├── .gitignore               # Excluded dependencies, build artifacts, and .env files
└── docker-compose.yml       # Full-stack Compose orchestration
```

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Data Flow and Event Pipelines](docs/DATA_FLOW.md)
- [Module Reference](docs/MODULES.md)
- [Recommender Model](docs/RECOMMENDER_MODEL.md)
- [Execution Log](docs/EXECUTION_LOG.md)
