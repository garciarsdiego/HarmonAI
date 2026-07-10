export type Meter = readonly [number, number];

export interface BarBeatPosition {
  /** One-based bar number for display. */
  bar: number;
  /** One-based beat number in the meter's denominator unit. */
  beat: number;
  /** Fractional progress through the displayed beat, from 0 up to (but not including) 1. */
  beatFraction: number;
}

const validMeterValue = (value: number, fallback: number) =>
  Number.isFinite(value) && value > 0 ? value : fallback;

export const normalizeMeter = (meter: Meter): [number, number] => [
  Math.max(1, Math.round(validMeterValue(meter[0], 4))),
  Math.max(1, Math.round(validMeterValue(meter[1], 4))),
];

/** Duration of one notated beat expressed in quarter-note units. */
export const quarterNotesPerMeterBeat = (meter: Meter) => {
  const [, denominator] = normalizeMeter(meter);
  return 4 / denominator;
};

/** Duration of a full bar expressed in quarter-note units. */
export const quarterNotesPerBar = (meter: Meter) => {
  const [beats] = normalizeMeter(meter);
  return beats * quarterNotesPerMeterBeat(meter);
};

export const quarterNotesToBarBeat = (
  quarterNotePosition: number,
  meter: Meter,
): BarBeatPosition => {
  const [beatsPerBar] = normalizeMeter(meter);
  const beatDuration = quarterNotesPerMeterBeat(meter);
  const absoluteBeat = Math.max(0, quarterNotePosition) / beatDuration;
  const beatWithinBar = absoluteBeat % beatsPerBar;
  return {
    bar: Math.floor(absoluteBeat / beatsPerBar) + 1,
    beat: Math.floor(beatWithinBar) + 1,
    beatFraction: beatWithinBar - Math.floor(beatWithinBar),
  };
};

export const barBeatToQuarterNotes = (
  bar: number,
  beat: number,
  meter: Meter,
  beatFraction = 0,
) => {
  const [beatsPerBar] = normalizeMeter(meter);
  const absoluteBeat = Math.max(0, Math.floor(bar) - 1) * beatsPerBar
    + Math.max(0, beat - 1)
    + Math.max(0, beatFraction);
  return absoluteBeat * quarterNotesPerMeterBeat(meter);
};

export const isCompoundMeter = (meter: Meter) => {
  const [beats, denominator] = normalizeMeter(meter);
  return denominator === 8 && beats >= 6 && beats % 3 === 0;
};
