export type Role = 'STUDENT' | 'INSTRUCTOR' | 'ADMIN';
export type CourseLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'ALL_LEVELS';
export type LessonType = 'VIDEO' | 'TEXT';

export interface UserSkill {
  id: string;
  slug: string;
  name: string;
  source: string;
  proficiency?: number;
  acquiredAt: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  bio?: string | null;
  headline?: string | null;
  interests: string[];
  skills?: UserSkill[];
}

export interface CourseSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  level: CourseLevel;
  durationMinutes: number;
  coverColor?: string | null;
  coverImage?: string | null;
  icon?: string | null;
  isPublished?: boolean;
  archivedAt?: string | null;
  avgRating: number;
  ratingCount: number;
  enrollmentCount: number;
  instructor: {
    id: string;
    name: string;
    headline?: string | null;
  };
  tags: string[];
  skills: string[];
  score?: number;
  reason?: string;
  missingSkills?: string[];
}

export interface LessonOutline {
  id: string;
  title: string;
  order: number;
  type: LessonType;
  durationSeconds: number;
  isFreePreview: boolean;
  videoUrl?: string | null;
  contentMarkdown?: string | null;
  hasQuiz?: boolean;
}

export interface CourseDetail extends CourseSummary {
  modules: Array<{
    id: string;
    title: string;
    order: number;
    lessons: LessonOutline[];
  }>;
  isEnrolled: boolean;
  isWishlisted: boolean;
}

export interface LessonDetail {
  id: string;
  moduleId: string;
  courseId: string;
  title: string;
  order: number;
  type: LessonType;
  videoUrl?: string | null;
  contentMarkdown?: string | null;
  durationSeconds: number;
  isFreePreview: boolean;
  quiz?: {
    id: string;
    title?: string | null;
    passScore: number;
    questions: Array<{
      id: string;
      prompt: string;
      order: number;
      options: Array<{
        id: string;
        text: string;
        order: number;
      }>;
    }>;
  } | null;
}

export interface EnrollmentItem {
  id: string;
  status: 'ACTIVE' | 'COMPLETED';
  enrolledAt: string;
  completedAt?: string | null;
  progressPercent: number;
  completedLessons: number;
  totalLessons: number;
  course: {
    id: string;
    slug: string;
    title: string;
    category: string;
    level: CourseLevel;
    durationMinutes: number;
    coverColor?: string | null;
    coverImage?: string | null;
    icon?: string | null;
    instructor: { id: string; name: string; headline?: string | null };
  };
}

export interface CertificateItem {
  id: string;
  userId: string;
  courseId: string;
  serialNumber: string;
  issuedAt: string;
  user?: { id: string; name: string; email: string };
  course: {
    id: string;
    title: string;
    slug: string;
    category: string;
    instructor: { id: string; name: string };
  };
}

export interface RatingItem {
  id: string;
  userId: string;
  courseId: string;
  score: number;
  review?: string | null;
  createdAt: string;
  user: { id: string; name: string };
}
