import unittest
from unittest.mock import patch

from app import engine
from app.data_store import CatalogSnapshot, CatalogStore, CourseRecord, PeerProfile, SEED_COURSES, SEED_PEERS
from app.engine import clear_recommender_index_cache, recommend_for_user, recommend_similar, recommend_skillgap
from app.schemas import InternalEventPayload, RecommendSimilarRequest, RecommendSkillGapRequest, RecommendUserRequest


class RecommenderEngineTests(unittest.TestCase):
    def setUp(self) -> None:
        self.snapshot = CatalogSnapshot(
            courses={c.id: c for c in SEED_COURSES},
            peers={p.id: PeerProfile(p.id, list(p.interests), set(p.enrolled), set(p.watched), set(p.wishlisted)) for p in SEED_PEERS},
        )

    def test_excludes_enrolled_archived_and_unpublished_across_all_endpoints(self) -> None:
        self.snapshot.courses["c6"] = CourseRecord(
            id="c6",
            title="Design systems, from scratch",
            category="Design",
            tags=["design", "product"],
            skills=["design systems"],
            description="Archived design systems course",
            is_published=False,
            is_archived=True,
        )
        self.snapshot.courses["c8"] = CourseRecord(
            id="c8",
            title="Unpublished draft",
            category="Writing",
            tags=["writing"],
            skills=["presenting"],
            description="Draft presentation course",
            is_published=False,
            is_archived=False,
        )

        user_items = recommend_for_user(
            RecommendUserRequest(
                userId="demo",
                interests=["design", "product", "writing"],
                skills=["visual hierarchy"],
                enrolledCourseIds=["c1"],
                watchedCourseIds=["c1"],
                limit=8,
            ),
            self.snapshot,
        )
        user_ids = {i.courseId for i in user_items}
        self.assertNotIn("c1", user_ids)
        self.assertNotIn("c6", user_ids)
        self.assertNotIn("c8", user_ids)

        sim_items = recommend_similar(RecommendSimilarRequest(courseId="c1", limit=8), self.snapshot)
        sim_ids = {i.courseId for i in sim_items}
        self.assertNotIn("c1", sim_ids)
        self.assertNotIn("c6", sim_ids)
        self.assertNotIn("c8", sim_ids)

        gap_items = recommend_skillgap(
            RecommendSkillGapRequest(userId="demo", currentSkills=[], enrolledCourseIds=["c1"], limit=8),
            self.snapshot,
        )
        gap_ids = {i.courseId for i in gap_items}
        self.assertNotIn("c1", gap_ids)
        self.assertNotIn("c6", gap_ids)
        self.assertNotIn("c8", gap_ids)

    def test_tfidf_similarity_uses_description_and_title(self) -> None:
        # User interest "prompts" does not match tags/skills directly, only c5's description
        items = recommend_for_user(
            RecommendUserRequest(
                userId="new-user",
                interests=["prompts"],
                skills=[],
                enrolledCourseIds=[],
                watchedCourseIds=[],
                limit=8,
            ),
            self.snapshot,
        )
        by_id = {i.courseId: i for i in items}
        self.assertGreater(by_id["c5"].contentScore, 0.0)
        self.assertEqual(items[0].courseId, "c5")

        sim_items = recommend_similar(RecommendSimilarRequest(courseId="c1", limit=3), self.snapshot)
        self.assertEqual(len(sim_items), 3)
        self.assertNotIn("c1", {i.courseId for i in sim_items})

    def test_item_item_cooccurrence_boosts_collaborative_and_similar(self) -> None:
        # Add peers who co-enrolled in c2 and c8
        self.snapshot.peers["co1"] = PeerProfile("co1", [], {"c2", "c8"}, set(), set())
        self.snapshot.peers["co2"] = PeerProfile("co2", [], {"c2", "c8"}, set(), set())

        items = recommend_for_user(
            RecommendUserRequest(
                userId="learner-c2",
                interests=[],
                skills=[],
                enrolledCourseIds=["c2"],
                watchedCourseIds=["c2"],
                limit=8,
            ),
            self.snapshot,
        )
        by_id = {i.courseId: i for i in items}
        self.assertGreater(by_id["c8"].collaborativeScore, 0.0)

        sim_c2 = recommend_similar(RecommendSimilarRequest(courseId="c2", limit=8), self.snapshot)
        sim_by_id = {i.courseId: i for i in sim_c2}
        self.assertGreater(sim_by_id["c8"].score, 0.0)

    def test_cold_start_user_receives_ranked_active_courses(self) -> None:
        items = recommend_for_user(
            RecommendUserRequest(
                userId="brand-new",
                interests=[],
                skills=[],
                enrolledCourseIds=[],
                watchedCourseIds=[],
                limit=5,
            ),
            self.snapshot,
        )
        self.assertEqual(len(items), 5)
        self.assertTrue(all(i.reason for i in items))
        # Highest-rated / most-popular courses should rank first
        self.assertIn(items[0].courseId, {"c1", "c3"})

    def test_recommend_skillgap_filters_existing_skills(self) -> None:
        req = RecommendSkillGapRequest(
            userId="demo",
            currentSkills=["visual hierarchy", "storytelling", "composition"],
            enrolledCourseIds=["c1"],
            limit=5,
        )
        items = recommend_skillgap(req, self.snapshot)
        self.assertTrue(len(items) > 0)
        self.assertNotIn("c1", {i.courseId for i in items})
        self.assertTrue(all(len(i.missingSkills) > 0 for i in items))

    def test_wishlist_event_updates_collaborative_signal(self) -> None:
        store = CatalogStore(database_url=None)
        req = RecommendUserRequest(
            userId="demo",
            interests=["design", "product", "creative"],
            skills=[],
            enrolledCourseIds=["c1"],
            watchedCourseIds=[],
            limit=8,
        )
        before = {item.courseId: item.collaborativeScore for item in recommend_for_user(req, store.get_snapshot())}
        store.record_events([InternalEventPayload(userId="u1", courseId="c8", eventType="WISHLIST")])
        after_add = {item.courseId: item.collaborativeScore for item in recommend_for_user(req, store.get_snapshot())}
        self.assertGreater(after_add["c8"], before["c8"])

        store.record_events([InternalEventPayload(userId="u1", courseId="c8", eventType="WISHLIST_REMOVE")])
        after_remove = {item.courseId: item.collaborativeScore for item in recommend_for_user(req, store.get_snapshot())}
        self.assertEqual(after_remove["c8"], before["c8"])

    def test_recommender_index_reused_and_invalidated_on_changes(self) -> None:
        clear_recommender_index_cache()
        store = CatalogStore(database_url=None)
        snapshot = store.get_snapshot()

        user_req = RecommendUserRequest(
            userId="demo",
            interests=["design", "product"],
            skills=["visual hierarchy"],
            enrolledCourseIds=["c1"],
            watchedCourseIds=["c1"],
            limit=5,
        )
        sim_req = RecommendSimilarRequest(courseId="c1", limit=3)

        with (
            patch.object(engine, "_build_tfidf_matrix", wraps=engine._build_tfidf_matrix) as mock_tfidf,
            patch.object(engine, "_build_item_cooccurrence", wraps=engine._build_item_cooccurrence) as mock_cooc,
        ):
            # Repeated calls with unchanged snapshot reuse the cached index
            recommend_for_user(user_req, snapshot)
            recommend_similar(sim_req, snapshot)
            recommend_for_user(user_req, snapshot)
            recommend_similar(sim_req, snapshot)
            self.assertEqual(mock_tfidf.call_count, 1)
            self.assertEqual(mock_cooc.call_count, 1)

            # Course content change invalidates and rebuilds once
            snapshot.courses["c9"] = CourseRecord(
                id="c9",
                title="Design leadership workshop",
                category="Design",
                tags=["design", "leadership"],
                skills=["design leadership"],
                description="Lead design teams with clarity and craft.",
                avg_rating=4.9,
                enrollment_count=500,
            )
            recommend_for_user(user_req, snapshot)
            recommend_similar(sim_req, snapshot)
            self.assertEqual(mock_tfidf.call_count, 2)
            self.assertEqual(mock_cooc.call_count, 2)

            # New interaction event invalidates and rebuilds once
            store.record_events([InternalEventPayload(userId="u1", courseId="c9", eventType="ENROLL")])
            recommend_for_user(user_req, snapshot)
            self.assertEqual(mock_tfidf.call_count, 3)
            self.assertEqual(mock_cooc.call_count, 3)

    def test_view_event_ingestion_ranking_and_cache_invalidation(self) -> None:
        clear_recommender_index_cache()
        store = CatalogStore(database_url=None)
        snapshot = store.get_snapshot()
        req = RecommendUserRequest(
            userId="demo",
            interests=["design", "product", "creative"],
            skills=[],
            enrolledCourseIds=["c1"],
            watchedCourseIds=["c1"],
            limit=8,
        )

        with patch.object(engine, "_build_item_cooccurrence", wraps=engine._build_item_cooccurrence) as mock_cooc:
            before = {i.courseId: i.collaborativeScore for i in recommend_for_user(req, snapshot)}
            self.assertEqual(mock_cooc.call_count, 1)

            store.record_events([InternalEventPayload(userId="u1", courseId="c8", eventType="VIEW")])
            self.assertIn("c8", snapshot.peers["u1"].viewed)
            after_view = {i.courseId: i.collaborativeScore for i in recommend_for_user(req, snapshot)}
            self.assertEqual(mock_cooc.call_count, 2)
            self.assertGreater(after_view["c8"], before["c8"])

            # VIEW (0.15) must remain weaker than WATCH (0.35)
            store.record_events([InternalEventPayload(userId="u1", courseId="c8", eventType="WATCH")])
            after_watch = {i.courseId: i.collaborativeScore for i in recommend_for_user(req, snapshot)}
            self.assertGreater(after_watch["c8"], after_view["c8"])

    def test_postgres_loaded_view_events_populate_peer_viewed(self) -> None:
        query_results = [
            # Course rows
            [
                ("c1", "The art of visual storytelling", "desc 1", "Design", 4.9, 2400, True, None),
                ("c8", "The thoughtful presentation", "desc 8", "Writing", 4.7, 754, True, None),
            ],
            # CourseTag rows
            [("c1", "design"), ("c8", "writing")],
            # CourseSkill rows
            [("c1", "storytelling"), ("c8", "presenting")],
            # User rows (STUDENT)
            [("u1", ["design"])],
            # Enrollment rows
            [("u1", "c1")],
            # WATCH/COMPLETE rows
            [],
            # WishlistItem rows
            [],
            # VIEW rows
            [("u1", "c8")],
        ]

        class FakeCursor:
            def __init__(self) -> None:
                self._idx = 0

            def execute(self, _sql: str) -> None:
                self._rows = query_results[self._idx]
                self._idx += 1

            def fetchall(self):
                return self._rows

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

        class FakeConn:
            def cursor(self):
                return FakeCursor()

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

        with patch("psycopg.connect", return_value=FakeConn()):
            store = CatalogStore(database_url="postgresql://fake:fake@localhost:5432/fake")
            snapshot = store.get_snapshot()

        self.assertIn("c8", snapshot.peers["u1"].viewed)
        items = recommend_for_user(
            RecommendUserRequest(
                userId="demo",
                interests=["design"],
                skills=[],
                enrolledCourseIds=["c1"],
                watchedCourseIds=["c1"],
                limit=8,
            ),
            snapshot,
        )
        by_id = {i.courseId: i for i in items}
        self.assertGreater(by_id["c8"].collaborativeScore, 0.0)

    def test_internal_refresh_endpoint_returns_active_course_count(self) -> None:
        from fastapi import HTTPException
        from app.main import refresh_index, settings, store, verify_internal_key

        with self.assertRaises(HTTPException) as ctx:
            verify_internal_key(None)
        self.assertEqual(ctx.exception.status_code, 401)

        verify_internal_key(settings.internal_service_key)

        with patch.object(store, "get_snapshot", return_value=store._snapshot):
            body = refresh_index()

        self.assertEqual(body["status"], "refreshed")
        expected_active = sum(
            1 for c in store._snapshot.courses.values() if c.is_published and not c.is_archived
        )
        self.assertEqual(body["courses"], expected_active)


if __name__ == "__main__":
    unittest.main()
