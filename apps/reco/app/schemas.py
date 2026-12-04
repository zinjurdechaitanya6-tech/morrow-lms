from typing import Optional
from pydantic import BaseModel, Field


class RecommendUserRequest(BaseModel):
    userId: str
    interests: list[str] = Field(default_factory=list)
    skills: list[str] = Field(default_factory=list)
    enrolledCourseIds: list[str] = Field(default_factory=list)
    watchedCourseIds: list[str] = Field(default_factory=list)
    limit: int = Field(default=8, ge=1, le=50)


class UserRecommendationItem(BaseModel):
    courseId: str
    score: float
    contentScore: float
    collaborativeScore: float
    skillGapScore: float
    reason: str


class RecommendUserResponse(BaseModel):
    items: list[UserRecommendationItem]
    method: str = "hybrid"


class RecommendSimilarRequest(BaseModel):
    courseId: str
    excludeCourseIds: list[str] = Field(default_factory=list)
    limit: int = Field(default=6, ge=1, le=50)


class SimilarRecommendationItem(BaseModel):
    courseId: str
    score: float
    reason: str


class RecommendSimilarResponse(BaseModel):
    items: list[SimilarRecommendationItem]


class RecommendSkillGapRequest(BaseModel):
    userId: str
    currentSkills: list[str] = Field(default_factory=list)
    targetRoleOrSkills: list[str] = Field(default_factory=list)
    enrolledCourseIds: list[str] = Field(default_factory=list)
    limit: int = Field(default=8, ge=1, le=50)


class SkillGapRecommendationItem(BaseModel):
    courseId: str
    score: float
    missingSkills: list[str]
    reason: str


class RecommendSkillGapResponse(BaseModel):
    items: list[SkillGapRecommendationItem]


class InternalEventPayload(BaseModel):
    userId: str
    courseId: str
    eventType: str
    lessonId: Optional[str] = None


class InternalEventsBatchRequest(BaseModel):
    events: list[InternalEventPayload] = Field(default_factory=list)
