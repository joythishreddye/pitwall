"""The briefing homepage's rules (docs/briefs/001-briefing-homepage.md).

``snapshot.load_rows`` is the package's one database read, and it reads the
session times files (app.schedule) too. Everything else is pure functions over
those rows and a clock, with no network or LLM calls, so pytest can pin every
rule with a fixed clock.
"""
