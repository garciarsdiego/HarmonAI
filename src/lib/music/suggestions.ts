import type { HarmonicSuggestion, SuggestionGoal } from "./types";

export interface ModelSuggestionInput {
  title: string;
  description: string;
  chords: string[];
  technique: string;
  tension: number;
  confidence: number;
  tags: string[];
  explanation: string;
  voiceNotes?: string[];
}

export interface NormalizeModelSuggestionsOptions {
  goal: SuggestionGoal;
  projectChords: readonly string[];
  idSeed?: string;
}

const normalizeVoiceNote = (value: string) => {
  const normalized = value.trim().replaceAll("♯", "#").replaceAll("♭", "b");
  if (!/^[A-Ga-g](?:#{1,3}|b{1,3})?-?\d+$/.test(normalized)) return null;
  return `${normalized[0].toUpperCase()}${normalized.slice(1)}`;
};

/**
 * Converts structured model output into the app's stable suggestion contract.
 * Voice requests retain the current harmony and carry their generated line
 * separately, preventing a voice suggestion from silently changing chords.
 */
export const normalizeModelSuggestions = (
  suggestions: readonly ModelSuggestionInput[],
  options: NormalizeModelSuggestionsOptions,
): HarmonicSuggestion[] => {
  const idSeed = options.idSeed ?? Date.now().toString(36);
  const voiceGoal = options.goal === "voices";
  return suggestions.map((suggestion, index) => {
    const voiceNotes = voiceGoal
      ? (suggestion.voiceNotes ?? [])
        .map(normalizeVoiceNote)
        .filter((note): note is string => note !== null)
        .slice(0, 64)
      : [];
    return {
      id: `ai_${idSeed}_${index}`,
      title: suggestion.title.trim(),
      description: suggestion.description.trim(),
      chords: voiceGoal ? [...options.projectChords] : suggestion.chords.map((chord) => chord.trim()).filter(Boolean),
      source: "hybrid",
      technique: suggestion.technique.trim(),
      tension: Math.max(0, Math.min(1, suggestion.tension > 1 ? suggestion.tension / 10 : suggestion.tension)),
      confidence: Math.max(0, Math.min(1, suggestion.confidence)),
      tags: suggestion.tags.map((tag) => tag.trim()).filter(Boolean),
      explanation: suggestion.explanation.trim(),
      voiceNotes,
    };
  });
};
