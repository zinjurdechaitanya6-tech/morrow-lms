# Dataset & Database Schema

> **Status:** Implemented in [schema.prisma](../apps/api/prisma/schema.prisma) and [seed.ts](../apps/api/prisma/seed.ts).

## 1. Seed Dataset (Migrated from Prototype)
The initial seed dataset originates from [server.js](../server.js) and is loaded idempotently by [seed.ts](../apps/api/prisma/seed.ts):
- **Users & Roles:**
  - `1` Admin (`admin@morrow.local`)
  - `6` Instructors (`Mina Park`, `Jordan Lee`, `Sofia Ramirez`, `Theo Brooks`, `Amara Okafor`, `Alex Chen`)
  - `6` Learner profiles: `demo` (`Sam Taylor`) plus peer profiles `u1`–`u5` with declared `interests`, `UserSkill` records, `Enrollment`s, `LessonProgress`, `WishlistItem`s, `Rating`s, and `LearningEvent`s (`ENROLL`, `WATCH`).
  - Passwords are stored exclusively as salted `scrypt` hashes (`passwordHash`), never plaintext.
  - **Development Seed Credentials (Local Only):** All seeded accounts share the local development password `morrow-dev-seed-password` unless overridden via the `SEED_DEFAULT_PASSWORD` environment variable before running `npx prisma db seed`. Example accounts: `admin@morrow.local` (`ADMIN`), `mina@morrow.local` (`INSTRUCTOR`), `demo@morrow.local` (`STUDENT`, Sam Taylor), and `u1@morrow.local`–`u5@morrow.local` (`STUDENT`).
- **8 Courses (`c1`–`c8`):** Spanning `Design`, `Product`, `Data`, `Writing`, and `Technology` across `BEGINNER`, `INTERMEDIATE`, and `ALL_LEVELS`, each with normalized `Tag`s (`CourseTag`), `Skill`s (`CourseSkill`), a `Module`, `VIDEO`/`TEXT` `Lesson`s, and a sample `Quiz` on `c1` (`Start with the story`).

## 2. Prisma Schema & Key Constraints
- **Users & Skills:** `User` (`Role`: `STUDENT | INSTRUCTOR | ADMIN`), `Skill`, `Tag`, and explicit `UserSkill` join model (`source`: `QUIZ | COURSE | MANUAL`, `proficiency`, `acquiredAt`, unique `(userId, skillId)`).
- **Catalog:** `Course` (references `User` via `CourseInstructor`), `CourseTag`, `CourseSkill`, `Module` (unique `(courseId, order)`), `Lesson` (`VIDEO | TEXT`, unique `(moduleId, order)`).
- **Quizzes (Answer-Key Isolation):** `Quiz` (`lessonId` unique) -> `QuizQuestion` (`quizId, order` unique, optional `skillId`) -> `QuizOption` (`questionId, order` unique). Correct answers are stored in a separate `QuizQuestionAnswer` (`questionId` unique, `correctOptionId` unique) so learner-facing queries on `Quiz`/`QuizQuestion`/`QuizOption` never expose the answer key. `QuizAttempt` and `QuizResponse` (`(attemptId, questionId)` unique) record submissions.
- **Engagement & Progress:**
  - `Enrollment`: unique `(userId, courseId)`, `status` (`ACTIVE | COMPLETED`).
  - `LessonProgress`: unique `(enrollmentId, lessonId)`.
  - `Rating`: unique `(userId, courseId)`.
  - `WishlistItem`: composite PK `(userId, courseId)`.
  - `Certificate`: unique `serialNumber` and unique `(userId, courseId)`.
  - `LearningEvent`: indexed on `(userId, createdAt)`, `(courseId, eventType)`, and `createdAt`.

## 3. Application-Level Invariants (Enforced in `apps/api`)
Prisma cannot directly express cross-table or range check constraints in schema syntax; the API service layer must enforce:
1. **Enrollment-Lesson Consistency:** Before upserting `LessonProgress`, verify `lesson.module.courseId === enrollment.courseId`.
2. **Rating Bounds:** Enforce `1 <= score <= 5` (integer) on `POST`/`PATCH /ratings` DTOs and recalculate `Course.avgRating` and `ratingCount` inside a transaction.
3. **Quiz Option Ownership:** Verify `QuizQuestionAnswer.correctOptionId` and `QuizResponse.selectedOptionId` belong to the corresponding `questionId`.
4. **Certificate Eligibility:** Issue `Certificate` only when all lessons in the enrolled course are marked `completed: true`.
