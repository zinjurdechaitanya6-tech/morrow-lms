from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Iterable

from .schemas import InternalEventPayload

logger = logging.getLogger("morrow.reco.datastore")


@dataclass
class CourseRecord:
    id: str
    title: str
    category: str
    tags: list[str]
    skills: list[str]
    description: str = ""
    avg_rating: float = 0.0
    enrollment_count: int = 0
    is_published: bool = True
    is_archived: bool = False


@dataclass
class PeerProfile:
    id: str
    interests: list[str] = field(default_factory=list)
    enrolled: set[str] = field(default_factory=set)
    watched: set[str] = field(default_factory=set)
    wishlisted: set[str] = field(default_factory=set)
    viewed: set[str] = field(default_factory=set)


@dataclass
class CatalogSnapshot:
    courses: dict[str, CourseRecord]
    peers: dict[str, PeerProfile]


SEED_COURSES: list[CourseRecord] = [
    CourseRecord(
        "c1",
        "The art of visual storytelling",
        "Design",
        ["design", "storytelling", "creative", "visual"],
        ["visual hierarchy", "storytelling", "composition"],
        "Learn to shape ideas into clear, memorable visual stories. Build confidence with composition, type, and color.",
        4.9,
        2400,
    ),
    CourseRecord(
        "c2",
        "Product thinking for everyone",
        "Product",
        ["product", "strategy", "leadership", "business"],
        ["product strategy", "user research", "prioritization"],
        "A practical framework for building products people actually need, from first insight to confident launch.",
        4.8,
        1800,
    ),
    CourseRecord(
        "c3",
        "Data, made understandable",
        "Data",
        ["data", "analytics", "visualization", "business"],
        ["data analysis", "data storytelling", "dashboards"],
        "Turn messy data into useful decisions. Get hands-on with analysis, dashboards, and the stories behind the numbers.",
        4.9,
        3100,
    ),
    CourseRecord(
        "c4",
        "Write with clarity & confidence",
        "Writing",
        ["writing", "communication", "creative"],
        ["clear writing", "editing", "communication"],
        "Make every sentence earn its place. Find your voice, edit with intention, and write for the people reading.",
        4.7,
        986,
    ),
    CourseRecord(
        "c5",
        "Build your first AI workflow",
        "Technology",
        ["technology", "ai", "automation", "productivity"],
        ["AI fluency", "workflow design", "automation"],
        "Put AI to work on the tasks that matter. Design useful prompts and workflows that save time without losing your judgment.",
        4.8,
        4200,
    ),
    CourseRecord(
        "c6",
        "Design systems, from scratch",
        "Design",
        ["design", "product", "systems", "creative"],
        ["design systems", "components", "accessibility"],
        "Create a design system your team will love using. Learn foundations, tokens, components, and how to scale.",
        4.9,
        1200,
    ),
    CourseRecord(
        "c7",
        "Research that moves people",
        "Product",
        ["research", "product", "design", "strategy"],
        ["user research", "interviewing", "synthesis"],
        "Ask better questions, listen for what is unsaid, and turn research into a shared source of momentum.",
        4.8,
        1100,
    ),
    CourseRecord(
        "c8",
        "The thoughtful presentation",
        "Writing",
        ["communication", "writing", "leadership"],
        ["presenting", "communication", "storytelling"],
        "From a blank page to a room full of nodding heads. Build presentations people can follow, feel, and remember.",
        4.7,
        754,
    ),
]

SEED_PEERS: list[PeerProfile] = [
    PeerProfile("u1", ["design", "product", "creative"], {"c1"}, {"c1", "c7"}, {"c2"}),
    PeerProfile("u2", ["data", "technology", "business"], {"c3", "c5"}, {"c3"}, {"c2"}),
    PeerProfile("u3", ["design", "writing", "communication"], {"c4", "c8"}, {"c1", "c4"}, {"c1"}),
    PeerProfile("u4", ["product", "technology", "strategy"], {"c2", "c5"}, {"c2", "c7"}, {"c3"}),
    PeerProfile("u5", ["design", "data", "product"], {"c6", "c3"}, {"c6", "c3"}, {"c7"}),
]


class CatalogStore:
    def __init__(self, database_url: str | None):
        self._database_url = database_url
        self._snapshot = self._build_seed_snapshot()

    def _build_seed_snapshot(self) -> CatalogSnapshot:
        return CatalogSnapshot(
            courses={c.id: c for c in SEED_COURSES},
            peers={
                p.id: PeerProfile(
                    p.id,
                    list(p.interests),
                    set(p.enrolled),
                    set(p.watched),
                    set(p.wishlisted),
                    set(p.viewed),
                )
                for p in SEED_PEERS
            },
        )

    def get_snapshot(self) -> CatalogSnapshot:
        if self._database_url:
            loaded = self._try_load_from_postgres(self._database_url)
            if loaded is not None:
                self._snapshot = loaded
        return self._snapshot

    def record_events(self, events: Iterable[InternalEventPayload]) -> int:
        count = 0
        for ev in events:
            peer = self._snapshot.peers.setdefault(ev.userId, PeerProfile(id=ev.userId))
            if ev.eventType == "ENROLL":
                peer.enrolled.add(ev.courseId)
            elif ev.eventType in ("WATCH", "COMPLETE"):
                peer.watched.add(ev.courseId)
            elif ev.eventType == "WISHLIST":
                peer.wishlisted.add(ev.courseId)
            elif ev.eventType == "WISHLIST_REMOVE":
                peer.wishlisted.discard(ev.courseId)
            elif ev.eventType == "VIEW":
                peer.viewed.add(ev.courseId)
            count += 1
        return count

    def _try_load_from_postgres(self, database_url: str) -> CatalogSnapshot | None:
        try:
            import psycopg  # type: ignore
        except Exception:
            return None

        try:
            with psycopg.connect(database_url, connect_timeout=2) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        '''
                        SELECT c.id, c.title, c.description, c.category, c."avgRating", c."enrollmentCount",
                               c."isPublished", c."archivedAt"
                        FROM "Course" c
                        WHERE c."isPublished" = true AND c."archivedAt" IS NULL
                        '''
                    )
                    course_rows = cur.fetchall()
                    if not course_rows:
                        return None

                    courses: dict[str, CourseRecord] = {}
                    for cid, title, description, category, avg_rating, enrollment_count, is_pub, archived_at in course_rows:
                        courses[cid] = CourseRecord(
                            id=cid,
                            title=title,
                            description=description or "",
                            category=category,
                            tags=[],
                            skills=[],
                            avg_rating=float(avg_rating or 0.0),
                            enrollment_count=int(enrollment_count or 0),
                            is_published=bool(is_pub),
                            is_archived=archived_at is not None,
                        )

                    cur.execute(
                        '''
                        SELECT ct."courseId", t.name
                        FROM "CourseTag" ct
                        JOIN "Tag" t ON t.id = ct."tagId"
                        '''
                    )
                    for cid, tag_name in cur.fetchall():
                        if cid in courses:
                            courses[cid].tags.append(tag_name.lower())

                    cur.execute(
                        '''
                        SELECT cs."courseId", s.name
                        FROM "CourseSkill" cs
                        JOIN "Skill" s ON s.id = cs."skillId"
                        '''
                    )
                    for cid, skill_name in cur.fetchall():
                        if cid in courses:
                            courses[cid].skills.append(skill_name.lower())

                    peers: dict[str, PeerProfile] = {}
                    cur.execute('SELECT id, interests FROM "User" WHERE role = \'STUDENT\'')
                    for uid, interests in cur.fetchall():
                        peers[uid] = PeerProfile(
                            id=uid,
                            interests=[i.lower() for i in (interests or [])],
                        )

                    cur.execute('SELECT "userId", "courseId" FROM "Enrollment"')
                    for uid, cid in cur.fetchall():
                        if uid in peers:
                            peers[uid].enrolled.add(cid)

                    cur.execute(
                        '''
                        SELECT "userId", "courseId"
                        FROM "LearningEvent"
                        WHERE "eventType" IN ('WATCH', 'COMPLETE')
                        '''
                    )
                    for uid, cid in cur.fetchall():
                        if uid in peers:
                            peers[uid].watched.add(cid)

                    cur.execute('SELECT "userId", "courseId" FROM "WishlistItem"')
                    for uid, cid in cur.fetchall():
                        if uid in peers:
                            peers[uid].wishlisted.add(cid)

                    cur.execute(
                        '''
                        SELECT "userId", "courseId"
                        FROM "LearningEvent"
                        WHERE "eventType" = 'VIEW'
                        '''
                    )
                    for uid, cid in cur.fetchall():
                        if uid in peers:
                            peers[uid].viewed.add(cid)

                    return CatalogSnapshot(courses=courses, peers=peers)
        except Exception as exc:
            logger.debug("Using fallback snapshot (PostgreSQL unavailable: %s)", exc)
            return None
