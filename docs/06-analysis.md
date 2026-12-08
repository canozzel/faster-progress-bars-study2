# 06 — Analysis workflow

Script: `analysis/analyse.py` (Python ≥ 3.9, standard library only). Plan: `analysis/analysis_plan.json`
(**DRAFT — freeze before main data collection**). Tests: `analysis/test_analyse.py`.

```bash
python3 analysis/analyse.py study2-main-all-sessions-….zip --out analysis/output
python3 analysis/analyse.py pilot.zip --mode pilot --out analysis/output-pilot
python3 analysis/analyse.py examples/synthetic-export.zip --mode synthetic --out /tmp/syn   # demo only
```

Outputs: `report.md`, `pairwise_scores.csv`, `pairwise_matrix.csv`, `ranking.csv`,
`self_comparisons.csv`, `group_comparisons.csv`, `results.json`.

## Data selection

* Only rows of the requested mode (default `main`); other modes in the input are ignored with a
  warning; the script stops if the mode has no sessions.
* Sessions with status in `include_session_statuses` (default: `completed`). Optional
  `max_interrupted_attempts_per_session`, `exclude_participant_ids`. **No exclusion based on
  responses** (frequent "equal", self-comparison answers, noticing equal durations).
* Practice trials and unanswered trials are excluded. Missing responses are never recoded.

## Coding (comparison of condition A vs B, A before B in `condition_order`)

| Trial | Response | Score for A over B |
|---|---|---|
| A first, B second | first | +1 |
| A first, B second | second | −1 |
| B first, A second | first | −1 |
| B first, A second | second | +1 |
| either order | equal | 0 |

**Descriptive pairwise preference score** = (n choosing A − n choosing B) / (all valid A-vs-B
responses), **ties included in the denominator**, both orders pooled. This is the paper's metric
(worked example p.1546: (16 − 6)/40 = 0.25; reproduced in `test_paper_worked_example`). The matrix
cell (row, column) is the score of the row over the column (antisymmetric). Scores by order
(A shown first vs. B shown first) are reported to inspect order effects.

**A score of 0.30 does not mean the bar appeared 30 % faster.** It means that, among the responses
for that comparison, the share choosing A exceeded the share choosing B by 0.30. This study does not
estimate a percentage change in perceived duration.

**Descriptive ranking**: mean of a condition's six pairwise scores (the paper's "preference scores
against all other behaviors are averaged", p.1547), plus raw counts. Descriptive only.

**Self-comparisons** (A then A) are kept in the raw data and summarised separately
(first/second/equal counts per condition: an index of order bias and of how often "equal" is used
when stimuli are identical). They never enter the pairwise scores and are not used to exclude anyone.

## Inference

The paper used "a two-sided sign test of the null hypothesis that each function was equally likely
to be preferred" (p.1546). Its counts (40 per pair = 20 participants × 2 orders) suggest responses
were pooled as if independent; tie handling and multiplicity correction are not reported.

Our default (configurable, freeze before data):

* **Unit of analysis: participant.** For each pair, each participant's two responses (A→B and B→A;
  `require_both_orders: true`) are averaged to a score in {−1, −0.5, 0, 0.5, 1}.
* **Exact two-sided sign test** on the participant scores: participants with score > 0 vs < 0;
  participants with score 0 are dropped from the test (standard sign-test tie handling) and reported.
* **Family and correction:** the 21 unordered pairs of distinct conditions form one family,
  Holm–Bonferroni adjusted. The five grouped comparisons (direction: backward vs still, backward vs
  forward; velocity change: accelerating vs still, decelerating vs still, decelerating vs constant —
  the comparisons named on pp.1546–1547) form two families (`direction`, `velocity_change`), Holm within
  each. Group membership is our operationalisation (the paper does not define it).
* **Original-style pooled test** (response-level sign test, ties dropped) is printed in a separate
  column *for comparison with the paper only*; it ignores the dependence between a participant's
  responses and is not the primary inference.

Remaining decision (see `08` §B.11): with only two responses per participant per pair, the
participant-level sign test has low power and coarse scores; a model-based alternative (e.g.
Bradley–Terry / Thurstonian model with participant random effects, or a mixed-effects ordinal model)
would use the data more fully but needs to be specified and justified before data collection. We
have not implemented one.

## Never

Hard-coded expected results; fabricated data; mixing synthetic, demo or pilot data into main results.
The example output in `examples/analysis-output-synthetic/` comes from **random synthetic responses
with no built-in effect** and must not be presented as findings.
