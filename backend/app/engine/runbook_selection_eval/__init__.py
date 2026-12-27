"""The offline corpus and gates of runbook selection (R21-RBS SPEC section 13).

``corpus`` holds the tune split (written in code, the Demo storylines, the built-ins' own
rules, the shared rules, routine telemetry and adversarial seeds) and loads the holdout
split from ``holdout.json``, which a separate agent writes without seeing the weights
(RBS-D25). ``gate`` runs a selection method over a split and checks the gates G1 to G11.
Nothing here calls a model or reads a log source; it is package data and pure code, run by
the offline backend tests (no new CI lane).
"""
