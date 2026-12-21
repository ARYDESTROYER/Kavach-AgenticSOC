"""The hunt evaluation harness (Round 20, HUNT SPEC 4.12.6 and HUNT-08).

``corpus`` builds the seeded evaluation corpus (the ``full`` profile with the December
storylines and the 124 investigator scenarios LOGS' corpus lane reads, and the
``review`` profile with the daily review's canaries) and loads it behind the real
Elasticsearch connector on strict in-memory fakes. ``canaries`` holds the canary table
and the rotation override. The tool gate and the scripted planner (HUNT-08) join them
in part 1 item 8.
"""
