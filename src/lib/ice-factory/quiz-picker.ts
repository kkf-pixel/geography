import type { QuizQuestion, UnitNumber } from "./types";

export function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Picks the next revision question for the selected units:
 * 1. Prioritizes unseen questions (so students cover the full exam syllabus).
 * 2. Avoids repeating the immediately preceding question ID.
 * 3. Once all selected questions have been seen, mixes missed questions back in for spaced repetition.
 */
export function pickNextQuestion(params: {
  allQuestions: readonly QuizQuestion[];
  selectedUnits: readonly UnitNumber[];
  seenIds: Set<string>;
  missedIds: Set<string>;
  lastQuestionId: string | null;
}): {
  question: QuizQuestion;
  shuffledOptions: { text: string; originalIndex: number }[];
  resetSeen: boolean;
} {
  const { allQuestions, selectedUnits, seenIds, missedIds, lastQuestionId } = params;
  const unitSet = new Set(selectedUnits);
  const pool = allQuestions.filter((q) => unitSet.has(q.unit));
  const safePool = pool.length > 0 ? pool : [...allQuestions];

  // Unseen candidates first
  let candidates = safePool.filter((q) => !seenIds.has(q.id) && q.id !== lastQuestionId);
  let resetSeen = false;

  // If unseen pool exhausted, prioritize previously missed questions (excluding immediate last)
  if (candidates.length === 0) {
    const missedCandidates = safePool.filter((q) => missedIds.has(q.id) && q.id !== lastQuestionId);
    if (missedCandidates.length > 0 && Math.random() < 0.7) {
      candidates = missedCandidates;
    } else {
      resetSeen = true;
      candidates = safePool.filter((q) => q.id !== lastQuestionId);
      if (candidates.length === 0) candidates = safePool;
    }
  }

  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  const indexed = chosen.options.map((text, originalIndex) => ({ text, originalIndex }));
  return {
    question: chosen,
    shuffledOptions: shuffleArray(indexed),
    resetSeen,
  };
}
