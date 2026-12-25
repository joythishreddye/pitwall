/**
 * The engineer's saved answers (constants/race-answers.json, written by backend/scripts/write_race_answers.py): for each
 * season, a track's question on the homepage and its answer. The question names the winner and where they started, so
 * an answer goes unused the moment the result it was written from changes.
 */
export type RaceAnswers = Record<string, Record<string, string>>;

/** The saved answer to a question a track asks, or null when the chat has to answer it. */
export function savedAnswer(answers: RaceAnswers | null, season: number | null, question: string): string | null {
  if (!answers || season == null) return null;
  const saved = answers[season];
  return saved && Object.hasOwn(saved, question) ? saved[question] : null;
}
