"""Unit tests for analysis/analyse.py using small, hand-constructed (synthetic) inputs with known answers."""

import copy
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import analyse as A  # noqa: E402

PLAN = json.loads((Path(__file__).resolve().parent / "analysis_plan.json").read_text())


def session(sid, pid, mode="main", status="completed"):
    return {"session_id": sid, "participant_id": pid, "mode": mode, "session_status": status}


def trial(sid, first, second, response, mode="main", practice=False, uid=None):
    chosen = first if response == "first" else second if response == "second" else ""
    return {
        "session_id": sid, "participant_id": sid, "mode": mode, "trial_uid": uid or f"{sid}/{first}>{second}/{practice}",
        "is_practice": "true" if practice else "false", "first_condition": first, "second_condition": second,
        "response": response, "chosen_condition": chosen, "replay_count": "0",
        "responded_after_valid_presentation": "true" if response else "",
    }


def data(sessions, trials, attempts=None):
    return {"sessions": sessions, "trials": trials, "presentation_attempts": attempts or []}


def pair_row(res, a, b):
    for r in res["pairwise"]:
        if (r["condition_a"], r["condition_b"]) == (a, b):
            return r
    raise KeyError((a, b))


class CodingTests(unittest.TestCase):
    def test_code_response_both_orders(self):
        a, b = "still", "backward_decelerating"
        self.assertEqual(A.code_response(a, b, "first", a, b), 1)   # A shown first, A chosen
        self.assertEqual(A.code_response(a, b, "second", a, b), -1)  # A first, B chosen
        self.assertEqual(A.code_response(b, a, "first", a, b), -1)   # B shown first, B chosen -> reversed
        self.assertEqual(A.code_response(b, a, "second", a, b), 1)   # B first, A chosen
        self.assertEqual(A.code_response(b, a, "equal", a, b), 0)
        self.assertIsNone(A.code_response(a, b, "", a, b))          # missing stays missing
        self.assertIsNone(A.code_response(a, a, "first", a, a))     # self-comparison is not A-vs-B evidence
        self.assertIsNone(A.code_response(a, "forward_constant", "first", a, b))

    def test_sign_test_and_holm(self):
        self.assertAlmostEqual(A.sign_test_p(10, 0), 2 / 1024)
        self.assertAlmostEqual(A.sign_test_p(5, 5), 1.0)
        self.assertIsNone(A.sign_test_p(0, 0))
        self.assertAlmostEqual(A.sign_test_p(16, 6), 0.05248, places=4)
        adj = A.holm([0.01, 0.04, None, 0.03])
        self.assertAlmostEqual(adj[0], 0.03)
        self.assertAlmostEqual(adj[3], 0.06)
        self.assertAlmostEqual(adj[1], 0.06)  # monotone step-down
        self.assertIsNone(adj[2])


class AnalysisTests(unittest.TestCase):
    a, b = "still", "backward_decelerating"

    def base(self):
        a, b = self.a, self.b
        sessions = [session("S1", "P1"), session("S2", "P2")]
        trials = [
            trial("S1", a, b, "second"),  # b faster (-1)
            trial("S1", b, a, "first"),   # b faster (-1)
            trial("S2", a, b, "equal"),   # 0
            trial("S2", b, a, "second"),  # a faster (+1)
            trial("S1", a, a, "first"),   # self-comparisons
            trial("S2", b, b, "equal"),
        ]
        return sessions, trials

    def test_known_pairwise_score_and_matrix(self):
        s, t = self.base()
        res = A.analyse(data(s, t), copy.deepcopy(PLAN))
        r = pair_row(res, self.a, self.b)
        self.assertEqual((r["n_total"], r["n_a_faster"], r["n_b_faster"], r["n_equal"]), (4, 1, 2, 1))
        self.assertAlmostEqual(r["score_a_over_b"], (1 - 2) / 4)
        self.assertAlmostEqual(res["matrix"][f"{self.b}|{self.a}"], 0.25)
        self.assertAlmostEqual(res["matrix"][f"{self.a}|{self.b}"], -0.25)
        # by order: a first -> [-1, 0]; b first -> [-1, +1]
        self.assertAlmostEqual(r["score_when_a_first"], -0.5)
        self.assertAlmostEqual(r["score_when_b_first"], 0.0)
        # participant level: P1 mean -1, P2 mean +0.5
        self.assertEqual((r["participants_n"], r["participants_a_faster"], r["participants_b_faster"]), (2, 1, 1))
        self.assertAlmostEqual(r["p_participant_sign"], 1.0)

    def test_paper_worked_example(self):
        # Study 1 example in the paper: 16 prefer X, 6 prefer Y, 18 equal, 40 comparisons -> 0.25
        a, b = "forward_accelerating", "backward_constant"  # condition order: b (index 3) before a (index 4)
        sessions, trials = [], []
        k = 0
        for resp, n in (("x", 16), ("y", 6), ("eq", 18)):
            for _ in range(n):
                k += 1
                sid = f"S{k}"
                sessions.append(session(sid, f"P{k}"))
                first, second = (a, b) if k % 2 else (b, a)
                if resp == "eq":
                    r = "equal"
                else:
                    target = a if resp == "x" else b
                    r = "first" if first == target else "second"
                trials.append(trial(sid, first, second, r))
        res = A.analyse(data(sessions, trials), copy.deepcopy(PLAN))
        row = pair_row(res, b, a)
        self.assertEqual(row["n_total"], 40)
        self.assertAlmostEqual(-row["score_a_over_b"], 0.25)  # score of forward_accelerating over backward_constant
        self.assertAlmostEqual(row["p_original_style_pooled"], A.sign_test_p(16, 6))

    def test_self_comparisons_separated(self):
        s, t = self.base()
        res = A.analyse(data(s, t), copy.deepcopy(PLAN))
        self.assertEqual(res["response_counts"]["self"], {"first": 1, "equal": 1})
        still = next(r for r in res["self_comparisons"] if r["condition"] == "still")
        self.assertEqual((still["n"], still["first"]), (1, 1))
        self.assertEqual(sum(r["n_total"] for r in res["pairwise"]), 4)

    def test_missing_responses_not_counted(self):
        s, t = self.base()
        t.append(trial("S2", self.a, self.b, "", uid="extra-missing"))
        res = A.analyse(data(s, t), copy.deepcopy(PLAN))
        r = pair_row(res, self.a, self.b)
        self.assertEqual(r["n_total"], 4)
        self.assertEqual(r["n_equal"], 1)
        self.assertEqual(res["qc"]["unanswered_main_trials_in_included_sessions"], 1)

    def test_practice_pilot_and_incomplete_excluded(self):
        s, t = self.base()
        s += [session("S3", "P3", mode="pilot"), session("S4", "P4", status="stopped_by_participant")]
        t += [
            trial("S3", self.a, self.b, "first", mode="pilot"),
            trial("S4", self.a, self.b, "first"),
            trial("S1", self.a, self.b, "first", practice=True),
        ]
        res = A.analyse(data(s, t), copy.deepcopy(PLAN))
        self.assertEqual(pair_row(res, self.a, self.b)["n_total"], 4)
        self.assertEqual(res["qc"]["sessions_included"], 2)
        self.assertTrue(any("pilot" in w for w in res["warnings"]))
        self.assertEqual(res["qc"]["sessions_excluded"][0]["session_id"], "S4")

    def test_no_sessions_for_mode_fails_loudly(self):
        s, t = self.base()
        plan = copy.deepcopy(PLAN)
        plan["mode"] = "synthetic"
        with self.assertRaises(SystemExit):
            A.analyse(data(s, t), plan)

    def test_group_comparison_coding(self):
        sessions = [session("S1", "P1")]
        trials = [
            trial("S1", "backward_constant", "forward_constant", "first"),   # backward chosen -> +1
            trial("S1", "forward_decelerating", "backward_accelerating", "first"),  # forward chosen -> -1
            trial("S1", "still", "backward_decelerating", "second"),  # backward chosen -> +1 (backward vs still)
        ]
        res = A.analyse(data(sessions, trials), copy.deepcopy(PLAN))
        g = {x["name"]: x for x in res["group_comparisons"]}
        self.assertEqual(g["backward vs forward"]["n_responses"], 2)
        self.assertAlmostEqual(g["backward vs forward"]["pooled_score_g1_over_g2"], 0.0)
        self.assertAlmostEqual(g["backward vs still"]["pooled_score_g1_over_g2"], 1.0)


if __name__ == "__main__":
    unittest.main()
