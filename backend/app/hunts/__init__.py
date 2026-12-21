"""Hunting content shipped with the release (Round 20, HUNT SPEC 4.12.1 and 4.12.2).

``usecases/`` holds the 18 hunt use cases (one TOML file each, read by
:mod:`app.hunts.catalog`); ``library/`` holds the built-in hunts (read by
``app.hunts.library``). Both are package data, versioned by the release, read only at
runtime. Every value in them is synthetic: addresses from the RFC 5737 and RFC 3849
documentation ranges and domains under ``.example``.
"""
