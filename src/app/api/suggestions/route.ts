import { createHash } from "node:crypto";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { NextResponse } from "next/server";
import { z } from "zod";
import { normalizeModelSuggestions } from "@/lib/music/suggestions";

export const runtime = "nodejs";

const ChordSchema = z.object({
  id: z.string().max(120),
  symbol: z.string().min(1).max(40),
  beats: z.number().positive().max(64),
  velocity: z.number().min(0).max(1),
  inversion: z.number().int().min(0).max(6),
  voicing: z.enum(["close", "open", "drop2", "drop3"]),
  source: z.enum(["user", "library", "theory", "ai"]).optional(),
});

const LocalSuggestionSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  chords: z.array(z.string()),
  source: z.enum(["theory", "ai", "hybrid"]),
  technique: z.string(),
  tension: z.number(),
  confidence: z.number(),
  tags: z.array(z.string()),
  explanation: z.string(),
});

const RequestSchema = z.object({
  project: z.object({
    name: z.string().max(120),
    context: z.object({
      tonic: z.string().max(8),
      mode: z.string().max(40),
      tempo: z.number().min(20).max(400),
      meter: z.tuple([z.number(), z.number()]),
      style: z.string().max(40),
      notation: z.string().max(40),
      temperament: z.string().max(40),
      concertPitch: z.number().min(380).max(480),
      enharmonic: z.string().max(40),
      theoryDensity: z.string().max(40),
      swing: z.number().min(0).max(1),
    }),
    chords: z.array(ChordSchema).max(64),
    keyChanges: z.array(z.object({
      beat: z.number().finite().min(0).max(1_000_000),
      tonic: z.string().max(8),
      mode: z.string().max(40),
    }).passthrough()).max(128).optional(),
    tracks: z.array(z.object({
      name: z.string().max(80),
      role: z.enum(["melody", "voice", "bass"]),
      notes: z.array(z.object({
        note: z.string().max(12),
        start: z.number(),
        duration: z.number().positive(),
        velocity: z.number().min(0).max(1),
      }).passthrough()).max(256),
    }).passthrough()).max(64),
  }),
  goal: z.enum(["continue", "reharmonize", "tension", "resolve", "modulate", "voices"]),
  mood: z.string().max(80),
  complexity: z.number().int().min(1).max(10),
  prompt: z.string().max(600).optional(),
  localSuggestions: z.array(LocalSuggestionSchema).max(8),
});

const ModelSuggestionSchema = z.object({
  suggestions: z.array(z.object({
    title: z.string().max(80),
    description: z.string().max(180),
    chords: z.array(z.string().max(40)).min(1).max(12),
    technique: z.string().max(80),
    tension: z.number().int().min(1).max(10),
    confidence: z.number().min(0).max(1),
    tags: z.array(z.string().max(32)).max(4),
    explanation: z.string().max(500),
    voiceNotes: z.array(z.string().max(12)).max(64),
  })).min(1).max(5),
});

const buckets = new Map<string, { count: number; resetAt: number }>();
const suggestionCache = new Map<string, { expiresAt: number; model: string; suggestions: ReturnType<typeof normalizeModelSuggestions> }>();
const CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 128;

const allowRequest = (identifier: string) => {
  const now = Date.now();
  if (buckets.size > 1_000) {
    for (const [key, value] of buckets) if (value.resetAt < now) buckets.delete(key);
  }
  const bucket = buckets.get(identifier);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(identifier, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (bucket.count >= 10) return false;
  bucket.count += 1;
  return true;
};

const suggestionCacheKey = (body: z.infer<typeof RequestSchema>) => createHash("sha256")
  .update(JSON.stringify({
    context: body.project.context,
    chords: body.project.chords.map(({ symbol, beats, inversion, voicing }) => ({ symbol, beats, inversion, voicing })),
    keyChanges: body.project.keyChanges,
    tracks: body.project.tracks.map((track) => ({
      role: track.role,
      notes: track.notes.map(({ note, start, duration }) => ({ note, start, duration })),
    })),
    goal: body.goal,
    mood: body.mood,
    complexity: body.complexity,
    prompt: body.prompt,
    localSuggestions: body.localSuggestions.map(({ technique, chords }) => ({ technique, chords })),
  }))
  .digest("hex");

const safeIdentifier = (request: Request) => {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  return createHash("sha256").update(`harmonic-desk:${forwarded}`).digest("hex").slice(0, 32);
};

export async function POST(request: Request) {
  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json({ error: "AI suggestions are not configured. Theory suggestions remain available." }, { status: 503 });
  }

  const identifier = safeIdentifier(request);
  let body: z.infer<typeof RequestSchema>;
  try {
    body = RequestSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "The suggestion request is invalid." }, { status: 400 });
  }

  const cacheKey = suggestionCacheKey(body);
  const cached = suggestionCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(
      { suggestions: cached.suggestions, model: cached.model, cached: true },
      { headers: { "Cache-Control": "private, max-age=0", "X-Harmonic-Cache": "hit" } },
    );
  }
  if (cached) suggestionCache.delete(cacheKey);
  if (!allowRequest(identifier)) {
    return NextResponse.json({ error: "Too many suggestion requests. Try again in one minute." }, { status: 429 });
  }

  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 20_000, maxRetries: 1 });
  const model = process.env.OPENAI_MODEL || "gpt-5.5";

  const systemPrompt = [
    "You are the harmonic suggestion layer inside a music workstation.",
    "Return musically playable chord symbols and concise English explanations.",
    "Respect the supplied key, mode, temperament, melody notes, style, goal, and requested complexity.",
    "Use the deterministic theory suggestions as evidence, but make the alternatives meaningfully distinct.",
    "Prefer correct enharmonic spelling. Do not claim audio analysis when only symbolic notes are provided.",
    "For voice goals, keep the chord progression and populate voiceNotes with one practical upper harmony line; otherwise use an empty voiceNotes array.",
  ].join(" ");

  try {
    const response = await openai.responses.parse({
      model,
      store: false,
      safety_identifier: identifier,
      reasoning: { effort: "low" },
      input: [
        { role: "system", content: systemPrompt },
        { role: "user", content: JSON.stringify(body) },
      ],
      text: {
        format: zodTextFormat(ModelSuggestionSchema, "harmonic_suggestions"),
        verbosity: "low",
      },
    }, { signal: request.signal });

    const parsed = response.output_parsed;
    if (!parsed) {
      return NextResponse.json({ error: "The model did not return usable suggestions." }, { status: 502 });
    }

    const suggestions = normalizeModelSuggestions(parsed.suggestions, {
      goal: body.goal,
      projectChords: body.project.chords.map((chord) => chord.symbol),
    });
    suggestionCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, model, suggestions });
    while (suggestionCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = suggestionCache.keys().next().value as string | undefined;
      if (!oldestKey) break;
      suggestionCache.delete(oldestKey);
    }

    return NextResponse.json(
      { suggestions, model, cached: false },
      { headers: { "Cache-Control": "private, max-age=0", "X-Harmonic-Cache": "miss" } },
    );
  } catch (error) {
    const status = error instanceof OpenAI.APIError ? error.status : 500;
    const message = status === 401
      ? "The OpenAI API key was rejected."
      : status === 429
        ? "The OpenAI request limit was reached. Theory suggestions remain available."
        : "AI suggestions are temporarily unavailable. Theory suggestions remain available.";
    return NextResponse.json({ error: message }, { status: status && status >= 400 && status < 600 ? status : 500 });
  }
}
