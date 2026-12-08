#!/usr/bin/env python3
"""
Analysis of exported data for the Study 2 reconstruction (Harrison, Yeo & Hudson, CHI 2010).

Standard library only (Python 3.9+). Reads an export .zip (or an unzipped export folder) produced by
the app and writes descriptive results, QC checks and (optionally) participant-level sign tests.

    python3 analysis/analyse.py path/to/export.zip --out analysis/output
    python3 analysis/analyse.py examples/synthetic --mode synthetic --out analysis/output-synthetic

IMPORTANT
* The preference score (n_A - n_B) / n_total is a descriptive index in [-1, 1]. A score of 0.30 does NOT
  mean a bar appeared 30 % faster. This study does not estimate a percentage change in perceived
  duration (the paper's ~11 % figure comes from Study 4, a different procedure).
* Nothing here contains expected results. All numbers are computed from the input data.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

HERE = Path(__file__).resolve().parent
DEFAULT_PLAN = HERE / "analysis_plan.json"
REQUIRED_FILES = ["sessions.csv", "trials.csv", "presentation_attempts.csv"]


# --------------------------------------------------------------------------------------------
# Loading
# --------------------------------------------------------------------------------------------

def read_csv_text(text: str) -> List[Dict[str, str]]:
    return list(csv.DictReader(io.StringIO(text.lstrip("﻿"), newline="")))


def load_export(path: Path) -> Dict[str, List[Dict[str, str]]]:
    files: Dict[str, str] = {}
    if path.is_file() and path.suffix.lower() == ".zip":
        with zipfile.ZipFile(path) as z:
            for name in REQUIRED_FILES:
                files[name] = z.read(name).decode("utf-8-sig")
    elif path.is_dir():
        for name in REQUIRED_FILES:
            files[name] = (path / name).read_text(encoding="utf-8-sig")
    else:
        raise SystemExit(f"Input must be an export .zip or a folder containing {REQUIRED_FILES}: {path}")
    return {name.replace(".csv", ""): read_csv_text(text) for name, text in files.items()}


def load_many(paths: Iterable[Path]) -> Dict[str, List[Dict[str, str]]]:
    merged: Dict[str, List[Dict[str, str]]] = defaultdict(list)
    for p in paths:
        for k, rows in load_export(p).items():
            merged[k].extend(rows)
    # de-duplicate (the same session may appear in a per-session and an all-session export)
    keys = {"sessions": "session_id", "trials": "trial_uid", "presentation_attempts": "attempt_id"}
    for k, key in keys.items():
        seen: Dict[str, Dict[str, str]] = {}
        for r in merged[k]:
            seen[r[key]] = r
        merged[k] = list(seen.values())
    return dict(merged)


def is_true(v: str) -> bool:
    return str(v).strip().lower() == "true"


# --------------------------------------------------------------------------------------------
# Statistics helpers
# --------------------------------------------------------------------------------------------

def sign_test_p(n_pos: int, n_neg: int) -> Optional[float]:
    """Exact two-sided sign (binomial, p=0.5) test. Ties must already be removed."""
    n = n_pos + n_neg
    if n == 0:
        return None
    k = min(n_pos, n_neg)
    tail = sum(math.comb(n, i) for i in range(k + 1)) / (2 ** n)
    return min(1.0, 2 * tail)


def holm(pvals: List[Optional[float]]) -> List[Optional[float]]:
    """Holm-Bonferroni step-down adjusted p-values. None entries are excluded from the family."""
    idx = [i for i, p in enumerate(pvals) if p is not None]
    m = len(idx)
    order = sorted(idx, key=lambda i: pvals[i])  # type: ignore[arg-type]
    adj: List[Optional[float]] = [None] * len(pvals)
    running = 0.0
    for rank, i in enumerate(order):
        val = min(1.0, (m - rank) * pvals[i])  # type: ignore[operator]
        running = max(running, val)
        adj[i] = running
    return adj


def code_response(first: str, second: str, response: str, a: str, b: str) -> Optional[int]:
    """
    Score of condition a versus condition b for one trial:
    +1 if a was perceived faster, -1 if b was perceived faster, 0 for 'equal'.
    Works for both presentation orders (a first or b first). None if the trial is not an a/b trial
    or the response is missing.
    """
    if {first, second} != {a, b} or a == b or response not in ("first", "second", "equal"):
        return None
    if response == "equal":
        return 0
    chosen = first if response == "first" else second
    return 1 if chosen == a else -1


def fmt(v, d=3) -> str:
    if v is None:
        return ""
    if isinstance(v, float):
        if math.isnan(v):
            return ""
        s = f"{v:.{d}f}"
        return s[1:] if s.startswith("-") and float(s) == 0 else s  # no "-0.000"
    return str(v)


# --------------------------------------------------------------------------------------------
# Core analysis
# --------------------------------------------------------------------------------------------

def analyse(data: Dict[str, List[Dict[str, str]]], plan: dict) -> dict:
    mode = plan["mode"]
    conds: List[str] = plan["condition_order"]
    warnings: List[str] = []

    sessions_all = data["sessions"]
    modes_present = sorted({s["mode"] for s in sessions_all})
    other = [m for m in modes_present if m != mode]
    if other:
        warnings.append(f"Input also contains modes {other}; they are ignored (analysing mode '{mode}' only).")
    sessions = [s for s in sessions_all if s["mode"] == mode]
    if not sessions:
        raise SystemExit(f"No sessions with mode '{mode}' in the input (modes present: {modes_present}).")

    attempts = [a for a in data["presentation_attempts"] if a["mode"] == mode]
    trials_all = [t for t in data["trials"] if t["mode"] == mode]
    unknown = sorted(({t["first_condition"] for t in trials_all} | {t["second_condition"] for t in trials_all}) - set(conds))
    if unknown:
        raise SystemExit(f"Unknown condition IDs in data: {unknown}")

    # ---- inclusion ---------------------------------------------------------------------------
    invalid_by_session = Counter(a["session_id"] for a in attempts if a["is_valid"] == "false")
    included, excluded = [], []
    for s in sessions:
        reasons = []
        if s["session_status"] not in plan["include_session_statuses"]:
            reasons.append(f"status={s['session_status']}")
        lim = plan.get("max_interrupted_attempts_per_session")
        if lim is not None and invalid_by_session[s["session_id"]] > lim:
            reasons.append(f"interrupted_attempts={invalid_by_session[s['session_id']]}>{lim}")
        if s["participant_id"] in plan.get("exclude_participant_ids", []):
            reasons.append("participant_id listed in plan")
        (excluded if reasons else included).append((s, reasons))
    inc_ids = {s["session_id"] for s, _ in included}
    pid_of = {s["session_id"]: s["participant_id"] for s in sessions}
    dup = [p for p, n in Counter(pid_of[i] for i in inc_ids).items() if n > 1]
    if dup:
        warnings.append(f"Participant IDs with more than one included session: {dup}. Each session is treated as a separate participant unit below; resolve before final analysis.")

    main_trials = [t for t in trials_all if not is_true(t["is_practice"])]
    inc_trials = [t for t in main_trials if t["session_id"] in inc_ids]
    answered = [t for t in inc_trials if t["response"] in ("first", "second", "equal")]

    # ---- QC ----------------------------------------------------------------------------------
    completeness = []
    expected_pairs = {(a, b) for a in conds for b in conds}
    for s, _ in included:
        ts = [t for t in main_trials if t["session_id"] == s["session_id"]]
        pairs = Counter((t["first_condition"], t["second_condition"]) for t in ts)
        ans = [t for t in ts if t["response"] in ("first", "second", "equal")]
        completeness.append({
            "session_id": s["session_id"],
            "participant_id": s["participant_id"],
            "main_trials": len(ts),
            "answered": len(ans),
            "all_49_ordered_pairs_once": set(pairs) == expected_pairs and all(v == 1 for v in pairs.values()),
            "self_comparisons": sum(1 for t in ts if t["first_condition"] == t["second_condition"]),
            "responses_without_valid_presentation": sum(1 for t in ans if t.get("responded_after_valid_presentation") != "true"),
            "interrupted_attempts": invalid_by_session[s["session_id"]],
            "replays": sum(int(t["replay_count"] or 0) for t in ts),
        })
    attempt_reasons = Counter(a["invalid_reason"] or "(none)" for a in attempts if a["is_valid"] == "false")
    flagged = Counter(f for a in attempts for f in (a["attempt_flags"].split(";") if a["attempt_flags"] else []))
    observed = [float(a[f"{p}_observed_ms"]) for a in attempts if a["attempt_status"] == "completed" for p in ("first", "second") if a[f"{p}_observed_ms"]]
    not_synced = [s["session_id"] for s, _ in included if s.get("sync_state") not in (None, "", "complete")]
    if not_synced:
        warnings.append(f"Included session(s) whose central record is not 'complete' (responses may still be missing on the server): {not_synced}")
    qc = {
        "sessions_by_status": dict(Counter(s["session_status"] for s in sessions)),
        "sessions_by_sync_state": dict(Counter(s.get("sync_state") or "(local export)" for s in sessions)),
        "calibration_methods": dict(Counter(s.get("calibration_method") or "(n/a)" for s, _ in included)),
        "sessions_included": len(included),
        "sessions_excluded": [{"session_id": s["session_id"], "participant_id": s["participant_id"], "reasons": r} for s, r in excluded],
        "presentation_attempts_total": len(attempts),
        "presentation_attempts_invalid": sum(attempt_reasons.values()),
        "invalid_reasons": dict(attempt_reasons),
        "attempt_flags": dict(flagged),
        "observed_bar_ms": {"n": len(observed), "min": min(observed) if observed else None, "max": max(observed) if observed else None, "mean": sum(observed) / len(observed) if observed else None},
        "completeness": completeness,
        "unanswered_main_trials_in_included_sessions": len(inc_trials) - len(answered),
    }

    # ---- response counts ---------------------------------------------------------------------
    non_self = [t for t in answered if t["first_condition"] != t["second_condition"]]
    self_tr = [t for t in answered if t["first_condition"] == t["second_condition"]]
    response_counts = {
        "all_main": dict(Counter(t["response"] for t in answered)),
        "non_self": dict(Counter(t["response"] for t in non_self)),
        "self": dict(Counter(t["response"] for t in self_tr)),
    }
    self_rows = []
    for c in conds:
        ts = [t for t in self_tr if t["first_condition"] == c]
        cnt = Counter(t["response"] for t in ts)
        self_rows.append({"condition": c, "n": len(ts), "first": cnt["first"], "second": cnt["second"], "equal": cnt["equal"]})

    # ---- pairwise ----------------------------------------------------------------------------
    pairs = [(conds[i], conds[j]) for i in range(len(conds)) for j in range(i + 1, len(conds))]
    rows = []
    for a, b in pairs:
        scores, by_order = [], {"a_first": [], "b_first": []}
        per_part: Dict[str, Dict[str, List[int]]] = defaultdict(lambda: {"a_first": [], "b_first": []})
        for t in non_self:
            sc = code_response(t["first_condition"], t["second_condition"], t["response"], a, b)
            if sc is None:
                continue
            order = "a_first" if t["first_condition"] == a else "b_first"
            scores.append(sc)
            by_order[order].append(sc)
            per_part[t["session_id"]][order].append(sc)
        n = len(scores)
        na, nb, ne = scores.count(1), scores.count(-1), scores.count(0)
        row = {
            "condition_a": a, "condition_b": b, "n_total": n, "n_a_faster": na, "n_b_faster": nb, "n_equal": ne,
            "score_a_over_b": (na - nb) / n if n else None,
            "n_a_first": len(by_order["a_first"]),
            "score_when_a_first": sum(by_order["a_first"]) / len(by_order["a_first"]) if by_order["a_first"] else None,
            "n_b_first": len(by_order["b_first"]),
            "score_when_b_first": sum(by_order["b_first"]) / len(by_order["b_first"]) if by_order["b_first"] else None,
        }
        # participant-level
        need_both = plan["participant_level_sign_test"].get("require_both_orders", True)
        d = []
        for sid, o in per_part.items():
            if need_both and (not o["a_first"] or not o["b_first"]):
                continue
            vals = o["a_first"] + o["b_first"]
            d.append(sum(vals) / len(vals))
        pos, neg, zero = sum(x > 0 for x in d), sum(x < 0 for x in d), sum(x == 0 for x in d)
        row.update({
            "participants_n": len(d), "participants_a_faster": pos, "participants_b_faster": neg, "participants_tied": zero,
            "participant_mean_score": sum(d) / len(d) if d else None,
            "p_participant_sign": sign_test_p(pos, neg) if plan["participant_level_sign_test"]["enabled"] else None,
            "p_original_style_pooled": sign_test_p(na, nb) if plan.get("report_original_style_pooled_sign_test") else None,
        })
        rows.append(row)
    adj = holm([r["p_participant_sign"] for r in rows])
    for r, p in zip(rows, adj):
        r["p_participant_sign_holm"] = p

    # matrix + ranking
    score = {}
    for r in rows:
        if r["score_a_over_b"] is not None:
            score[(r["condition_a"], r["condition_b"])] = r["score_a_over_b"]
            score[(r["condition_b"], r["condition_a"])] = -r["score_a_over_b"]
    ranking = []
    for c in conds:
        vals = [score[(c, o)] for o in conds if o != c and (c, o) in score]
        chosen = sum(1 for t in non_self if t["chosen_condition"] == c)
        lost = sum(1 for t in non_self if c in (t["first_condition"], t["second_condition"]) and t["chosen_condition"] not in ("", c))
        ties = sum(1 for t in non_self if c in (t["first_condition"], t["second_condition"]) and t["response"] == "equal")
        ranking.append({"condition": c, "mean_pairwise_score": sum(vals) / len(vals) if vals else None, "comparisons_with_data": len(vals), "times_chosen_faster": chosen, "times_other_chosen": lost, "times_equal": ties})
    ranking.sort(key=lambda r: (-(r["mean_pairwise_score"] if r["mean_pairwise_score"] is not None else -9)))
    for i, r in enumerate(ranking, 1):
        r["descriptive_rank"] = i

    # group comparisons
    groups = []
    for g in plan.get("group_comparisons", []):
        g1, g2 = set(g["g1"]), set(g["g2"])
        sc_all, per = [], defaultdict(list)
        for t in non_self:
            f, s_ = t["first_condition"], t["second_condition"]
            if not ((f in g1 and s_ in g2) or (f in g2 and s_ in g1)):
                continue
            if t["response"] == "equal":
                sc = 0
            else:
                ch = f if t["response"] == "first" else s_
                sc = 1 if ch in g1 else -1
            sc_all.append(sc)
            per[t["session_id"]].append(sc)
        d = [sum(v) / len(v) for v in per.values()]
        pos, neg = sum(x > 0 for x in d), sum(x < 0 for x in d)
        groups.append({
            "name": g["name"], "family": g["family"], "n_responses": len(sc_all),
            "pooled_score_g1_over_g2": (sc_all.count(1) - sc_all.count(-1)) / len(sc_all) if sc_all else None,
            "participants_n": len(d), "participants_g1_faster": pos, "participants_g2_faster": neg, "participants_tied": len(d) - pos - neg,
            "p_participant_sign": sign_test_p(pos, neg),
            "p_original_style_pooled": sign_test_p(sc_all.count(1), sc_all.count(-1)),
        })
    for fam in {g["family"] for g in groups}:
        members = [g for g in groups if g["family"] == fam]
        for g, p in zip(members, holm([g["p_participant_sign"] for g in members])):
            g["p_participant_sign_holm"] = p

    # order effect (descriptive)
    order = {"non_self": dict(Counter(t["response"] for t in non_self)), "self": dict(Counter(t["response"] for t in self_tr))}

    return {
        "mode": mode, "plan_version": plan.get("plan_version"), "plan_status": plan.get("status"),
        "warnings": warnings, "qc": qc, "response_counts": response_counts, "self_comparisons": self_rows,
        "pairwise": rows, "matrix": {f"{a}|{b}": v for (a, b), v in score.items()}, "ranking": ranking,
        "group_comparisons": groups, "order_counts": order, "conditions": conds,
        "n_participants_included": len(included),
    }


# --------------------------------------------------------------------------------------------
# Output
# --------------------------------------------------------------------------------------------

def write_csv(path: Path, rows: List[dict], cols: Optional[List[str]] = None):
    cols = cols or (list(rows[0].keys()) if rows else [])
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(cols)
        for r in rows:
            w.writerow([fmt(r.get(c), 4) if isinstance(r.get(c), float) else ("" if r.get(c) is None else r.get(c)) for c in cols])


def write_outputs(res: dict, out: Path):
    out.mkdir(parents=True, exist_ok=True)
    conds = res["conditions"]
    write_csv(out / "pairwise_scores.csv", res["pairwise"])
    write_csv(out / "ranking.csv", res["ranking"])
    write_csv(out / "self_comparisons.csv", res["self_comparisons"])
    write_csv(out / "group_comparisons.csv", res["group_comparisons"])
    with (out / "pairwise_matrix.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["row_over_column"] + conds)
        for a in conds:
            w.writerow([a] + ["" if a == b or f"{a}|{b}" not in res["matrix"] else fmt(res["matrix"][f"{a}|{b}"], 4) for b in conds])
    (out / "results.json").write_text(json.dumps(res, indent=2), encoding="utf-8")
    (out / "report.md").write_text(render_report(res), encoding="utf-8")


def render_report(res: dict) -> str:
    conds = res["conditions"]
    short = {c: c.replace("backward_", "bwd_").replace("forward_", "fwd_").replace("accelerating", "acc").replace("decelerating", "dec").replace("constant", "const") for c in conds}
    L: List[str] = []
    if res["mode"] == "synthetic":
        L += ["> **SYNTHETIC DATA — NOT REAL PARTICIPANTS.** Numbers below only demonstrate the pipeline.", ""]
    L += [f"# Study 2 reconstruction — analysis report (mode: {res['mode']})", ""]
    L += [f"Analysis plan: {res['plan_version']} ({res['plan_status']})", ""]
    L += ["**How to read the scores.** A pairwise preference score is (n choosing A − n choosing B) / all valid A-vs-B responses, ties included in the denominator. It ranges from −1 to +1. It is a descriptive index of perceived-speed preference, **not** a percentage: 0.30 does not mean 'appeared 30 % faster'. This study does not estimate a percentage reduction in perceived duration.", ""]
    for w in res["warnings"]:
        L.append(f"- ⚠ {w}")
    q = res["qc"]
    L += ["", "## Quality control", "", f"- Sessions by status: {q['sessions_by_status']}", f"- Sessions by central sync state: {q['sessions_by_sync_state']}", f"- Calibration methods (included): {q['calibration_methods']}", f"- Included sessions (participant units): {q['sessions_included']}", f"- Excluded: {len(q['sessions_excluded'])} {[(e['session_id'], e['reasons']) for e in q['sessions_excluded']]}", f"- Presentation attempts: {q['presentation_attempts_total']} total, {q['presentation_attempts_invalid']} invalid/interrupted {q['invalid_reasons']}", f"- Attempt flags: {q['attempt_flags'] or 'none'}", f"- Observed bar durations (completed attempts, software clock): {q['observed_bar_ms']}", f"- Unanswered main trials in included sessions: {q['unanswered_main_trials_in_included_sessions']}", ""]
    L += ["| session | participant | main trials | answered | 49 pairs once | self | interrupted | replays |", "|---|---|---|---|---|---|---|---|"]
    for c in q["completeness"]:
        L.append(f"| {c['session_id']} | {c['participant_id']} | {c['main_trials']} | {c['answered']} | {c['all_49_ordered_pairs_once']} | {c['self_comparisons']} | {c['interrupted_attempts']} | {c['replays']} |")
    rc = res["response_counts"]
    L += ["", "## Response counts", "", f"- All main trials: {rc['all_main']}", f"- Different-condition trials: {rc['non_self']}", f"- Self-comparisons (same condition twice): {rc['self']}", ""]
    L += ["### Self-comparisons (descriptive only; not evidence about any condition and not an exclusion test)", "", "| condition | n | first | second | equal |", "|---|---|---|---|---|"]
    for r in res["self_comparisons"]:
        L.append(f"| {r['condition']} | {r['n']} | {r['first']} | {r['second']} | {r['equal']} |")
    L += ["", "## Pairwise preference matrix (row perceived faster than column; positive favours the row)", ""]
    L.append("| row \\ col | " + " | ".join(short[c] for c in conds) + " |")
    L.append("|---" * (len(conds) + 1) + "|")
    for a in conds:
        L.append(f"| **{short[a]}** | " + " | ".join("—" if a == b else fmt(res["matrix"].get(f"{a}|{b}"), 3) for b in conds) + " |")
    L += ["", "## Descriptive ranking (mean of a condition's six pairwise scores)", "", "| rank | condition | mean score | chosen faster | other chosen | equal |", "|---|---|---|---|---|---|"]
    for r in res["ranking"]:
        L.append(f"| {r['descriptive_rank']} | {r['condition']} | {fmt(r['mean_pairwise_score'])} | {r['times_chosen_faster']} | {r['times_other_chosen']} | {r['times_equal']} |")
    L += ["", "## Pairwise comparisons", "", "Participant-level exact two-sided sign test (unit = participant; each participant's responses to both orders averaged; tied participants dropped from the test), Holm-adjusted across the 21 pairs. The 'original-style' column pools responses as if independent (as the paper appears to have done) and is shown for comparison only.", "", "| A | B | n | A faster | B faster | equal | score A>B | A first | B first | participants (+/−/0) | p (participant) | p Holm | p original-style |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in res["pairwise"]:
        L.append(f"| {short[r['condition_a']]} | {short[r['condition_b']]} | {r['n_total']} | {r['n_a_faster']} | {r['n_b_faster']} | {r['n_equal']} | {fmt(r['score_a_over_b'])} | {fmt(r['score_when_a_first'])} | {fmt(r['score_when_b_first'])} | {r['participants_a_faster']}/{r['participants_b_faster']}/{r['participants_tied']} | {fmt(r['p_participant_sign'], 4)} | {fmt(r.get('p_participant_sign_holm'), 4)} | {fmt(r['p_original_style_pooled'], 4)} |")
    L += ["", "## Grouped comparisons (as described in the paper; Holm within each family)", "", "| comparison | family | responses | pooled score G1>G2 | participants (+/−/0) | p (participant) | p Holm | p original-style |", "|---|---|---|---|---|---|---|---|"]
    for g in res["group_comparisons"]:
        L.append(f"| {g['name']} | {g['family']} | {g['n_responses']} | {fmt(g['pooled_score_g1_over_g2'])} | {g['participants_g1_faster']}/{g['participants_g2_faster']}/{g['participants_tied']} | {fmt(g['p_participant_sign'], 4)} | {fmt(g.get('p_participant_sign_holm'), 4)} | {fmt(g['p_original_style_pooled'], 4)} |")
    L += ["", "_Generated by analysis/analyse.py. No expected results are encoded in this script._", ""]
    return "\n".join(L)


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("inputs", nargs="+", type=Path, help="export .zip file(s) or unzipped export folder(s)")
    ap.add_argument("--plan", type=Path, default=DEFAULT_PLAN)
    ap.add_argument("--mode", help="override plan mode (main / pilot / demo / synthetic)")
    ap.add_argument("--out", type=Path, default=HERE / "output")
    args = ap.parse_args(argv)
    plan = json.loads(args.plan.read_text(encoding="utf-8"))
    if args.mode:
        plan["mode"] = args.mode
    res = analyse(load_many(args.inputs), plan)
    write_outputs(res, args.out)
    print(f"Mode {res['mode']}: {res['n_participants_included']} included session(s). Wrote {args.out}/report.md and CSVs.")
    for w in res["warnings"]:
        print("WARNING:", w, file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
