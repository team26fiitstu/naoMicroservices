"""Offline HTTP contract tests for choreographies (graphs of states)."""
import json
import os
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

from tests._support import OfflineCase, ROOT

SERVICE_DIR = ROOT / "services/exerciseConfigService"
sys.path.insert(0, str(SERVICE_DIR))
from app import create_app  # noqa: E402
from app import storage  # noqa: E402
from app import choreography  # noqa: E402


class ChoreographyRoutes(OfflineCase):
    def setUp(self):
        super().setUp()
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        environment = patch.dict(os.environ, {"EXERCISES_DIR": temporary.name})
        environment.start()
        self.addCleanup(environment.stop)
        storage_dir = patch.object(storage, "EXERCISES_DIR", temporary.name)
        storage_dir.start()
        self.addCleanup(storage_dir.stop)
        app = create_app()
        app.config.update(TESTING=True)
        self.client = app.test_client()

    def create_exercise(self, name="Pohyb"):
        result = self.client.post("/exercise/create", json={
            "name": name,
            "pose_engine": "mediapipe",
            "frames": [{"keypoints": {"arm": [1, 2]}, "nao_angles": [0.1, 0.2]}],
        })
        self.assertEqual(result.status_code, 201)
        return result.json["id"]

    def make_doc(self, exercise_a, exercise_b, name="Trening 1"):
        return {
            "name": name,
            "initial_state": "s1",
            "states": [
                {"id": "s1", "exercise_id": exercise_a, "label": "Pohyb 1", "x": 120, "y": 80},
                {"id": "s2", "exercise_id": exercise_b, "label": "Pohyb 2", "x": 120, "y": 240},
            ],
            "transitions": [
                {"id": "t1", "from": "s1", "to": "s2", "label": "Pohyb 1 hotovy"},
            ],
        }

    def test_create_get_list_update_and_delete(self):
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        self.assertEqual(self.client.get("/choreography/list").json, [])

        created_resp = self.client.post("/choreography/create", json=self.make_doc(exercise_a, exercise_b))
        self.assertEqual(created_resp.status_code, 201)
        created = created_resp.json
        choreography_id = created["id"]
        self.assertEqual(created["schema_version"], 1)
        choreography.CHOREOGRAPHY_VALIDATOR.validate(created)
        self.assertEqual(created["name"], "Trening 1")
        self.assertEqual(created["initial_state"], "s1")
        self.assertIn("created_at", created)
        self.assertIn("updated_at", created)
        stored_file = self.root / "_choreographies" / f"{choreography_id}.json"
        self.assertTrue(stored_file.is_file())

        fetched = self.client.get(f"/choreography/{choreography_id}")
        self.assertEqual((fetched.status_code, fetched.json), (200, created))

        listed = self.client.get("/choreography/list")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(len(listed.json), 1)
        self.assertEqual(listed.json[0]["id"], choreography_id)
        self.assertEqual(listed.json[0]["state_count"], 2)

        # existing exercises must keep working and must not list choreographies
        self.assertEqual(len(self.client.get("/exercise/list").json), 2)
        health = self.client.get("/health").json
        self.assertEqual(health["exercise_count"], 2)
        self.assertEqual(health["choreography_count"], 1)

        updated_doc = self.make_doc(exercise_a, exercise_b, name="Trening 1 (updated)")
        updated_resp = self.client.put(f"/choreography/{choreography_id}", json=updated_doc)
        self.assertEqual(updated_resp.status_code, 200)
        self.assertEqual(updated_resp.json["name"], "Trening 1 (updated)")
        self.assertEqual(updated_resp.json["id"], choreography_id)
        self.assertEqual(updated_resp.json["created_at"], created["created_at"])
        self.assertNotEqual(updated_resp.json["updated_at"], created["updated_at"])

        deleted = self.client.delete(f"/choreography/{choreography_id}")
        self.assertEqual((deleted.status_code, deleted.json), (200, {"deleted": choreography_id}))
        self.assertFalse(stored_file.exists())
        self.assertEqual(self.client.get("/choreography/list").json, [])
        self.assertEqual(self.client.get(f"/choreography/{choreography_id}").status_code, 404)
        # the exercises themselves stay untouched
        self.assertEqual(len(self.client.get("/exercise/list").json), 2)

    def test_old_graph_with_blank_transition_label_remains_editable(self):
        exercise_id = self.create_exercise()
        doc = self.make_doc(exercise_id, exercise_id)
        stored = self.client.post("/choreography/create", json=doc).json
        url = f"/choreography/{stored['id']}"
        path = self.root / "_choreographies" / f"{stored['id']}.json"
        stored["transitions"][0]["label"] = "   "
        path.write_text(json.dumps(stored))

        loaded = self.client.get(url)
        self.assertEqual(loaded.status_code, 200)
        self.assertEqual(loaded.json["transitions"][0]["label"], "t1")
        doc["transitions"] = loaded.json["transitions"]
        doc["name"] = "Renamed"
        self.assertEqual(self.client.put(url, json=doc).status_code, 200)
        self.assertEqual(json.loads(path.read_text())["transitions"][0]["label"], "t1")

        doc["transitions"][0]["label"] = "   "
        self.assertEqual(self.client.put(url, json=doc).status_code, 400)

    def test_update_persists_ordered_bend_points_and_rejects_invalid_coordinates(self):
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        doc = self.make_doc(exercise_a, exercise_b)
        created = self.client.post("/choreography/create", json=doc).json
        url = f"/choreography/{created['id']}"
        self.assertNotIn("bend_points", created["transitions"][0])

        points = [{"x": 180.5, "y": -28}, {"x": 220, "y": 45}]
        doc["transitions"][0]["bend_points"] = points
        response = self.client.put(url, json=doc)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(url).json["transitions"][0]["bend_points"], points)

        for invalid in (None, {}, [{"x": 1}], [dict(points[0], ignored=True)], [{"x": True, "y": 12}], [{"x": 10**400, "y": 12}]):
            with self.subTest(invalid=invalid):
                doc["transitions"][0]["bend_points"] = invalid
                self.assertEqual(self.client.put(url, json=doc).status_code, 400)
                self.assertEqual(self.client.get(url).json["transitions"][0]["bend_points"], points)

        doc["transitions"][0]["bend_points"] = []
        self.assertEqual(self.client.put(url, json=doc).status_code, 200)
        self.assertEqual(self.client.get(url).json["transitions"][0]["bend_points"], [])

    def test_validation_rejects_invalid_graphs_and_does_not_persist_anything(self):
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        base_doc = self.make_doc(exercise_a, exercise_b)

        invalid_docs = {
            "unsupported schema version": {**base_doc, "schema_version": 2},
            "blank name": {**base_doc, "name": "   "},
            "unknown exercise hash": {**base_doc, "states": [
                {"id": "s1", "exercise_id": "deadbeef", "label": "Ghost", "x": 0, "y": 0},
                base_doc["states"][1],
            ]},
            "missing exercise_id": {**base_doc, "states": [
                {"id": "s1", "label": "Pohyb 1", "x": 0, "y": 0},
                base_doc["states"][1],
            ]},
            "path-traversal exercise_id": {**base_doc, "states": [
                {"id": "s1", "exercise_id": "../outside", "label": "Escape", "x": 0, "y": 0},
                base_doc["states"][1],
            ]},
            "transition to a foreign state": {**base_doc, "transitions": [
                {"id": "t1", "from": "s1", "to": "s9", "label": "bad"},
            ]},
            "transition by exercise id instead of state id": {**base_doc, "transitions": [
                {"id": "t1", "from": exercise_a, "to": exercise_b, "label": "old model"},
            ]},
            "missing initial_state": {**base_doc, "initial_state": None},
            "initial_state not in states": {**base_doc, "initial_state": "s9"},
            "duplicate transition id": {**base_doc, "transitions": [
                {"id": "t1", "from": "s1", "to": "s2", "label": "a"},
                {"id": "t1", "from": "s2", "to": "s1", "label": "b"},
            ]},
            "duplicate state id": {**base_doc, "states": [
                {"id": "s1", "exercise_id": exercise_a, "label": "Pohyb 1", "x": 0, "y": 0},
                {"id": "s1", "exercise_id": exercise_b, "label": "Pohyb 2", "x": 10, "y": 10},
            ]},
            "duplicate state label": {**base_doc, "states": [
                {"id": "s1", "exercise_id": exercise_a, "label": "Pohyb", "x": 0, "y": 0},
                {"id": "s2", "exercise_id": exercise_b, "label": "Pohyb", "x": 10, "y": 10},
            ]},
            "same label with extra spaces": {**base_doc, "states": [
                {"id": "s1", "exercise_id": exercise_a, "label": "Pohyb", "x": 0, "y": 0},
                {"id": "s2", "exercise_id": exercise_b, "label": "Pohyb ", "x": 10, "y": 10},
            ]},
            "blank state label": {**base_doc, "states": [
                {"id": "s1", "exercise_id": exercise_a, "label": "   ", "x": 0, "y": 0},
                base_doc["states"][1],
            ]},
            "unsafe state id": {**base_doc, "states": [
                {"id": "../s1", "exercise_id": exercise_a, "label": "Pohyb 1", "x": 0, "y": 0},
                base_doc["states"][1],
            ]},
            "old state_id field": {**base_doc, "states": [
                {"state_id": exercise_a, "label": "Pohyb 1", "x": 0, "y": 0},
                base_doc["states"][1],
            ]},
            "missing name": {**base_doc, "name": ""},
            "non-numeric position": {**base_doc, "states": [
                {"id": "s1", "exercise_id": exercise_a, "label": "Pohyb 1", "x": "left", "y": 0},
                base_doc["states"][1],
            ]},
            "empty states": {**base_doc, "states": []},
            "non-finite x (NaN)": {**base_doc, "states": [
                {"id": "s1", "exercise_id": exercise_a, "label": "Pohyb 1", "x": float("nan"), "y": 0},
                base_doc["states"][1],
            ]},
            "non-finite y (Infinity)": {**base_doc, "states": [
                {"id": "s1", "exercise_id": exercise_a, "label": "Pohyb 1", "x": 0, "y": float("inf")},
                base_doc["states"][1],
            ]},
        }
        for description, doc in invalid_docs.items():
            with self.subTest(description=description):
                result = self.client.post("/choreography/create", json=doc)
                self.assertEqual(result.status_code, 400)
                self.assertIn("errors", result.json)
                self.assertTrue(len(result.json["errors"]) > 0)
        self.assertEqual(self.client.get("/choreography/list").json, [])

        self.assertEqual(self.client.post("/choreography/create", data="not json").status_code, 400)

        # Every invalid replacement must leave the stored graph and timestamps intact.
        created = self.client.post("/choreography/create", json=base_doc).json
        choreography_id = created["id"]
        path = self.root / "_choreographies" / f"{choreography_id}.json"
        original = path.read_bytes()
        for description, doc in invalid_docs.items():
            with self.subTest(update=description):
                rejected = self.client.put(f"/choreography/{choreography_id}", json=doc)
                self.assertEqual(rejected.status_code, 400)
                self.assertEqual(rejected.json["error"], "invalid choreography")
                self.assertTrue(rejected.json["errors"])
                self.assertEqual(path.read_bytes(), original)
        self.assertEqual(self.client.get(f"/choreography/{choreography_id}").json, created)

    def test_unknown_or_malformed_id_returns_404(self):
        for choreography_id in ("deadbeef", "../etc", "not-hex!!"):
            with self.subTest(choreography_id=choreography_id):
                self.assertEqual(self.client.get(f"/choreography/{choreography_id}").status_code, 404)
                self.assertEqual(
                    self.client.put(f"/choreography/{choreography_id}", json={}).status_code, 404,
                )
                self.assertEqual(self.client.delete(f"/choreography/{choreography_id}").status_code, 404)

    def test_create_rejects_unknown_fields(self):
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        doc = {**self.make_doc(exercise_a, exercise_b), "extra_field": "not in schema"}

        result = self.client.post("/choreography/create", json=doc)
        self.assertEqual(result.status_code, 400)
        self.assertEqual(self.client.get("/choreography/list").json, [])

    def test_create_rejects_unknown_fields_inside_states_and_transitions(self):
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        for collection in ("states", "transitions"):
            with self.subTest(collection=collection):
                doc = self.make_doc(exercise_a, exercise_b)
                doc[collection][0]["extra_field"] = "not in schema"
                result = self.client.post("/choreography/create", json=doc)
                self.assertEqual(result.status_code, 400)
        self.assertEqual(self.client.get("/choreography/list").json, [])

    def test_versioned_and_legacy_graphs_can_be_edited_without_losing_metadata(self):
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        doc = {**self.make_doc(exercise_a, exercise_b), "schema_version": 1}
        created = self.client.post("/choreography/create", json=doc)
        self.assertEqual(created.status_code, 201)
        stored = created.json
        path = self.root / "_choreographies" / f"{stored['id']}.json"
        legacy = dict(stored)
        legacy.pop("schema_version")
        path.write_text(json.dumps(legacy))

        fetched = self.client.get(f"/choreography/{stored['id']}")
        self.assertEqual(fetched.json["schema_version"], 1)
        edited = {**fetched.json, "name": "Updated from editor"}
        updated = self.client.put(f"/choreography/{stored['id']}", json=edited)
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json["id"], stored["id"])
        self.assertEqual(updated.json["created_at"], stored["created_at"])
        persisted = json.loads(path.read_text())
        self.assertEqual(persisted, updated.json)
        choreography.CHOREOGRAPHY_VALIDATOR.validate(persisted)

        for invalid in ({**edited, "schema_version": 2}, {**edited, "extra_field": True}):
            with self.subTest(invalid=invalid):
                rejected = self.client.put(f"/choreography/{stored['id']}", json=invalid)
                self.assertEqual(rejected.status_code, 400)
                self.assertEqual(json.loads(path.read_text()), persisted)

    def test_malformed_document_in_choreographies_dir_does_not_break_listing_or_delete(self):
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        self.client.post("/choreography/create", json=self.make_doc(exercise_a, exercise_b))

        choreographies_dir = self.root / "_choreographies"
        # Simulate a manually edited file that is valid JSON but not an object.
        (choreographies_dir / "broken.json").write_text("[1, 2, 3]")

        listed = self.client.get("/choreography/list")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(len(listed.json), 1)

        health = self.client.get("/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json["choreography_count"], 1)

        # an exercise not referenced by the broken file must still be deletable
        unused = self.create_exercise("Unused")
        self.assertEqual(self.client.delete(f"/exercise/{unused}").status_code, 200)

    def test_self_loop_transition_is_allowed(self):
        # Design confirmation (SCRUM-90): a transition may connect a state to
        # itself, e.g. "retry this pose".
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        doc = self.make_doc(exercise_a, exercise_b)
        doc["transitions"] = [{"id": "t1", "from": "s1", "to": "s1", "label": "Retry"}]

        result = self.client.post("/choreography/create", json=doc)
        self.assertEqual(result.status_code, 201)

    def test_one_outgoing_transition_per_state(self):
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        doc = self.make_doc(exercise_a, exercise_b)
        created = self.client.post("/choreography/create", json=doc).json
        url = f"/choreography/{created['id']}"

        for target in ("s1", "s2"):
            with self.subTest(target=target):
                extra = {"id": "extra", "from": "s1", "to": target, "label": "Extra"}
                branching = {**doc, "transitions": [*doc["transitions"], extra]}
                for response in (
                    self.client.post("/choreography/create", json=branching),
                    self.client.put(url, json=branching),
                ):
                    self.assertEqual(response.status_code, 400)
                    self.assertIn("state 's1' may have at most one outgoing transition", response.json["errors"])
        self.assertEqual(self.client.get(url).json["transitions"], doc["transitions"])

        incoming = {"id": "loop", "from": "s2", "to": "s2", "label": "Retry"}
        allowed = {**doc, "transitions": [*doc["transitions"], incoming]}
        self.assertEqual(self.client.put(url, json=allowed).status_code, 200)

    def test_legacy_outgoing_transitions_can_be_removed_incrementally(self):
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        doc = self.make_doc(exercise_a, exercise_b)
        created = self.client.post("/choreography/create", json=doc).json
        url = f"/choreography/{created['id']}"
        legacy = [*doc["transitions"],
                  {"id": "loop", "from": "s1", "to": "s1", "label": "Retry"},
                  {"id": "parallel", "from": "s1", "to": "s2", "label": "Repeat"}]
        path = choreography.choreography_path(created["id"])
        Path(path).write_text(json.dumps({**created, "transitions": legacy}))

        reduced = {**doc, "transitions": legacy[:2]}
        self.assertEqual(self.client.put(url, json=reduced).status_code, 200)
        self.assertEqual(self.client.put(url, json={**doc, "transitions": legacy}).status_code, 400)
        self.assertEqual(self.client.put(url, json=doc).status_code, 200)

    def test_same_exercise_in_several_states_is_allowed(self):
        # each state has its own id, so one exercise can be repeated, e.g. rest between exercises
        exercise = self.create_exercise("Odpocinok")
        other = self.create_exercise("Cvik A")
        doc = {
            "name": "S opakovanim",
            "initial_state": "s1",
            "states": [
                {"id": "s1", "exercise_id": exercise, "label": "Odpocinok po rozcvicke", "x": 0, "y": 0},
                {"id": "s2", "exercise_id": other, "label": "Cvik A", "x": 240, "y": 0},
                {"id": "s3", "exercise_id": exercise, "label": "Odpocinok po cviku A", "x": 480, "y": 0},
            ],
            "transitions": [
                {"id": "t1", "from": "s1", "to": "s2", "label": "Hotovo"},
                {"id": "t2", "from": "s2", "to": "s3", "label": "Hotovo"},
            ],
        }

        created = self.client.post("/choreography/create", json=doc)
        self.assertEqual(created.status_code, 201)
        self.assertEqual([s["exercise_id"] for s in created.json["states"]], [exercise, other, exercise])
        self.assertEqual(self.client.delete(f"/exercise/{exercise}").status_code, 409)

    def test_deleting_exercise_used_in_choreography_is_rejected(self):
        exercise_a = self.create_exercise("Pohyb 1")
        exercise_b = self.create_exercise("Pohyb 2")
        created = self.client.post("/choreography/create", json=self.make_doc(exercise_a, exercise_b)).json

        blocked = self.client.delete(f"/exercise/{exercise_a}")
        self.assertEqual(blocked.status_code, 409)
        self.assertEqual(blocked.json["choreographies"], [{"id": created["id"], "name": created["name"]}])
        # the exercise itself must still exist
        self.assertEqual(self.client.get(f"/exercise/{exercise_a}").status_code, 200)

        # an exercise unused by any choreography can still be deleted freely
        unused = self.create_exercise("Unused")
        self.assertEqual(self.client.delete(f"/exercise/{unused}").status_code, 200)

        # once the choreography is gone, the exercise can be deleted too
        self.assertEqual(self.client.delete(f"/choreography/{created['id']}").status_code, 200)
        self.assertEqual(self.client.delete(f"/exercise/{exercise_a}").status_code, 200)
