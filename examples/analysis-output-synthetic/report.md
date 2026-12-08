> **SYNTHETIC DATA — NOT REAL PARTICIPANTS.** Numbers below only demonstrate the pipeline.

# Study 2 reconstruction — analysis report (mode: synthetic)

Analysis plan: analysis-plan-1.0.0 (DRAFT - review, then freeze (set status to FROZEN and record the date) BEFORE main data collection)

**How to read the scores.** A pairwise preference score is (n choosing A − n choosing B) / all valid A-vs-B responses, ties included in the denominator. It ranges from −1 to +1. It is a descriptive index of perceived-speed preference, **not** a percentage: 0.30 does not mean 'appeared 30 % faster'. This study does not estimate a percentage reduction in perceived duration.


## Quality control

- Sessions by status: {'completed': 11, 'stopped_by_participant': 1}
- Included sessions (participant units): 11
- Excluded: 1 [('S-SYNTH-012', ['status=stopped_by_participant'])]
- Presentation attempts: 654 total, 29 invalid/interrupted {'visibility_hidden': 29}
- Attempt flags: none
- Observed bar durations (completed attempts, software clock): {'n': 1250, 'min': 5000.027, 'max': 5015.99, 'mean': 5008.172344}
- Unanswered main trials in included sessions: 0

| session | participant | main trials | answered | 49 pairs once | self | interrupted | replays |
|---|---|---|---|---|---|---|---|
| S-SYNTH-001 | SYN-001 | 49 | 49 | True | 7 | 2 | 1 |
| S-SYNTH-002 | SYN-002 | 49 | 49 | True | 7 | 4 | 2 |
| S-SYNTH-003 | SYN-003 | 49 | 49 | True | 7 | 2 | 2 |
| S-SYNTH-004 | SYN-004 | 49 | 49 | True | 7 | 2 | 4 |
| S-SYNTH-005 | SYN-005 | 49 | 49 | True | 7 | 2 | 4 |
| S-SYNTH-006 | SYN-006 | 49 | 49 | True | 7 | 3 | 3 |
| S-SYNTH-007 | SYN-007 | 49 | 49 | True | 7 | 3 | 3 |
| S-SYNTH-008 | SYN-008 | 49 | 49 | True | 7 | 5 | 3 |
| S-SYNTH-009 | SYN-009 | 49 | 49 | True | 7 | 0 | 1 |
| S-SYNTH-010 | SYN-010 | 49 | 49 | True | 7 | 2 | 1 |
| S-SYNTH-011 | SYN-011 | 49 | 49 | True | 7 | 3 | 5 |

## Response counts

- All main trials: {'equal': 153, 'first': 189, 'second': 197}
- Different-condition trials: {'equal': 130, 'second': 166, 'first': 166}
- Self-comparisons (same condition twice): {'first': 23, 'equal': 23, 'second': 31}

### Self-comparisons (descriptive only; not evidence about any condition and not an exclusion test)

| condition | n | first | second | equal |
|---|---|---|---|---|
| still | 11 | 3 | 6 | 2 |
| backward_accelerating | 11 | 5 | 4 | 2 |
| backward_decelerating | 11 | 4 | 5 | 2 |
| backward_constant | 11 | 4 | 2 | 5 |
| forward_accelerating | 11 | 1 | 4 | 6 |
| forward_decelerating | 11 | 3 | 4 | 4 |
| forward_constant | 11 | 3 | 6 | 2 |

## Pairwise preference matrix (row perceived faster than column; positive favours the row)

| row \ col | still | bwd_acc | bwd_dec | bwd_const | fwd_acc | fwd_dec | fwd_const |
|---|---|---|---|---|---|---|---|
| **still** | — | 0.045 | 0.182 | 0.045 | 0.000 | -0.091 | 0.136 |
| **bwd_acc** | -0.045 | — | -0.091 | 0.045 | 0.227 | 0.091 | 0.045 |
| **bwd_dec** | -0.182 | 0.091 | — | -0.091 | 0.091 | 0.045 | -0.182 |
| **bwd_const** | -0.045 | -0.045 | 0.091 | — | 0.000 | 0.000 | -0.091 |
| **fwd_acc** | 0.000 | -0.227 | -0.091 | 0.000 | — | 0.045 | 0.227 |
| **fwd_dec** | 0.091 | -0.091 | -0.045 | 0.000 | -0.045 | — | -0.136 |
| **fwd_const** | -0.136 | -0.045 | 0.182 | 0.091 | -0.227 | 0.136 | — |

## Descriptive ranking (mean of a condition's six pairwise scores)

| rank | condition | mean score | chosen faster | other chosen | equal |
|---|---|---|---|---|---|
| 1 | still | 0.053 | 48 | 41 | 43 |
| 2 | backward_accelerating | 0.045 | 50 | 44 | 38 |
| 3 | forward_constant | 0.000 | 45 | 45 | 42 |
| 4 | forward_accelerating | -0.008 | 52 | 53 | 27 |
| 5 | backward_constant | -0.015 | 49 | 51 | 32 |
| 6 | backward_decelerating | -0.038 | 44 | 49 | 39 |
| 7 | forward_decelerating | -0.038 | 44 | 49 | 39 |

## Pairwise comparisons

Participant-level exact two-sided sign test (unit = participant; each participant's responses to both orders averaged; tied participants dropped from the test), Holm-adjusted across the 21 pairs. The 'original-style' column pools responses as if independent (as the paper appears to have done) and is shown for comparison only.

| A | B | n | A faster | B faster | equal | score A>B | A first | B first | participants (+/−/0) | p (participant) | p Holm | p original-style |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| still | bwd_acc | 22 | 8 | 7 | 7 | 0.045 | -0.091 | 0.182 | 5/3/3 | 0.7266 | 1.0000 | 1.0000 |
| still | bwd_dec | 22 | 9 | 5 | 8 | 0.182 | -0.182 | 0.545 | 5/3/3 | 0.7266 | 1.0000 | 0.4240 |
| still | bwd_const | 22 | 7 | 6 | 9 | 0.045 | 0.000 | 0.091 | 4/4/3 | 1.0000 | 1.0000 | 1.0000 |
| still | fwd_acc | 22 | 7 | 7 | 8 | 0.000 | -0.091 | 0.091 | 5/4/2 | 1.0000 | 1.0000 | 1.0000 |
| still | fwd_dec | 22 | 7 | 9 | 6 | -0.091 | 0.091 | -0.273 | 3/4/4 | 1.0000 | 1.0000 | 0.8036 |
| still | fwd_const | 22 | 10 | 7 | 5 | 0.136 | 0.000 | 0.273 | 5/2/4 | 0.4531 | 1.0000 | 0.6291 |
| bwd_acc | bwd_dec | 22 | 6 | 8 | 8 | -0.091 | -0.364 | 0.182 | 3/5/3 | 0.7266 | 1.0000 | 0.7905 |
| bwd_acc | bwd_const | 22 | 11 | 10 | 1 | 0.045 | 0.364 | -0.273 | 2/2/7 | 1.0000 | 1.0000 | 1.0000 |
| bwd_acc | fwd_acc | 22 | 11 | 6 | 5 | 0.227 | 0.182 | 0.273 | 4/2/5 | 0.6875 | 1.0000 | 0.3323 |
| bwd_acc | fwd_dec | 22 | 8 | 6 | 8 | 0.091 | 0.455 | -0.273 | 5/3/3 | 0.7266 | 1.0000 | 0.7905 |
| bwd_acc | fwd_const | 22 | 7 | 6 | 9 | 0.045 | 0.091 | 0.000 | 4/3/4 | 1.0000 | 1.0000 | 1.0000 |
| bwd_dec | bwd_const | 22 | 7 | 9 | 6 | -0.091 | -0.455 | 0.273 | 4/5/2 | 1.0000 | 1.0000 | 0.8036 |
| bwd_dec | fwd_acc | 22 | 10 | 8 | 4 | 0.091 | 0.000 | 0.182 | 5/3/3 | 0.7266 | 1.0000 | 0.8145 |
| bwd_dec | fwd_dec | 22 | 9 | 8 | 5 | 0.045 | -0.091 | 0.182 | 2/2/7 | 1.0000 | 1.0000 | 1.0000 |
| bwd_dec | fwd_const | 22 | 5 | 9 | 8 | -0.182 | 0.000 | -0.364 | 4/6/1 | 0.7539 | 1.0000 | 0.4240 |
| bwd_const | fwd_acc | 22 | 10 | 10 | 2 | 0.000 | 0.182 | -0.182 | 4/3/4 | 1.0000 | 1.0000 | 1.0000 |
| bwd_const | fwd_dec | 22 | 7 | 7 | 8 | 0.000 | 0.000 | 0.000 | 3/3/5 | 1.0000 | 1.0000 | 1.0000 |
| bwd_const | fwd_const | 22 | 7 | 9 | 6 | -0.091 | 0.000 | -0.182 | 2/2/7 | 1.0000 | 1.0000 | 0.8036 |
| fwd_acc | fwd_dec | 22 | 10 | 9 | 3 | 0.045 | 0.273 | -0.182 | 4/3/4 | 1.0000 | 1.0000 | 1.0000 |
| fwd_acc | fwd_const | 22 | 11 | 6 | 5 | 0.227 | 0.364 | 0.091 | 5/2/4 | 0.4531 | 1.0000 | 0.3323 |
| fwd_dec | fwd_const | 22 | 5 | 8 | 9 | -0.136 | -0.182 | -0.091 | 3/5/3 | 0.7266 | 1.0000 | 0.5811 |

## Grouped comparisons (as described in the paper; Holm within each family)

| comparison | family | responses | pooled score G1>G2 | participants (+/−/0) | p (participant) | p Holm | p original-style |
|---|---|---|---|---|---|---|---|
| backward vs still | direction | 66 | -0.091 | 4/5/2 | 1.0000 | 1.0000 | 0.4408 |
| backward vs forward | direction | 198 | 0.025 | 5/5/1 | 1.0000 | 1.0000 | 0.7381 |
| accelerating vs still | velocity_change | 44 | -0.023 | 5/4/2 | 1.0000 | 1.0000 | 1.0000 |
| decelerating vs still | velocity_change | 44 | -0.045 | 5/4/2 | 1.0000 | 1.0000 | 0.8555 |
| decelerating vs constant | velocity_change | 88 | -0.102 | 2/7/2 | 0.1797 | 0.5391 | 0.2892 |

_Generated by analysis/analyse.py. No expected results are encoded in this script._
