# Morrow Technical Documentation

This folder is the single source of truth for all technical documentation, architecture decisions, data flows, module breakdowns, recommender model details, datasets, and execution logs for the **Morrow Learning Platform**.

## Contents

| Document | Purpose |
| --- | --- |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | System architecture, service ownership, API contracts, setup commands, migration plan, and acceptance criteria |
| [DATA_FLOW.md](./DATA_FLOW.md) | Request lifecycles, event-driven pipelines, Redis caching/queues, and Meilisearch sync flows |
| [MODULES.md](./MODULES.md) | Detailed breakdown of modules across `apps/web`, `apps/api`, `apps/reco`, and `infra` |
| [RECOMMENDER_MODEL.md](./RECOMMENDER_MODEL.md) | Hybrid recommendation algorithm, feature engineering, how events feed learning, and fallback behavior |
| [DATASET_AND_SCHEMA.md](./DATASET_AND_SCHEMA.md) | Seed dataset (migrated from prototype), taxonomy, and PostgreSQL/Prisma data model |
| [EXECUTION_LOG.md](./EXECUTION_LOG.md) | Step-by-step implementation log, changed files, and validation checklists per phase |
