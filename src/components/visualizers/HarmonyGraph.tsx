"use client";

import { Chord, Note, Scale } from "@tonaljs/tonal";
import { useEffect, useRef, type KeyboardEvent } from "react";
import type { MusicalContext } from "@/lib/music/types";
import styles from "./Visualizer.module.css";

export type GraphHarmonicFunction = "tonic" | "predominant" | "dominant" | "chromatic";

export interface GraphChordNode {
  id: string;
  symbol: string;
  roman?: string;
  function: GraphHarmonicFunction;
  /** Normalized 0–1 coordinates; values above 1 are treated as viewBox coordinates. */
  x: number;
  y: number;
  detail?: string;
}

export interface GraphChordEdge {
  id?: string;
  from: string;
  to: string;
  label?: string;
  strength?: number;
  kind?: "functional" | "suggested";
}

export interface HarmonyGraphProps {
  context: MusicalContext;
  selectedChord?: string | null;
  progression?: readonly string[];
  suggestedChords?: readonly string[];
  nodes?: readonly GraphChordNode[];
  edges?: readonly GraphChordEdge[];
  onSelectChord?: (symbol: string) => void;
  onInsertChord?: (symbol: string) => void;
  onPreviewChord?: (symbol: string) => void;
  className?: string;
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"] as const;
const POSITIONS = [
  { x: 0.5, y: 0.16 },
  { x: 0.19, y: 0.43 },
  { x: 0.5, y: 0.45 },
  { x: 0.16, y: 0.76 },
  { x: 0.84, y: 0.76 },
  { x: 0.5, y: 0.84 },
  { x: 0.81, y: 0.43 },
] as const;

const DEFAULT_EDGE_BLUEPRINTS: Array<[number, number, string, number]> = [
  [0, 1, "departure", 0.55],
  [0, 3, "departure", 0.8],
  [0, 5, "relative", 0.72],
  [1, 4, "prepare", 0.95],
  [2, 5, "mediate", 0.5],
  [3, 4, "prepare", 0.9],
  [4, 0, "resolve", 1],
  [4, 5, "deceptive", 0.64],
  [5, 1, "cycle", 0.72],
  [6, 0, "resolve", 0.9],
];

const joinClasses = (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(" ");

const tonalModeName = (mode: MusicalContext["mode"]) => mode.replaceAll("-", " ");

const triadQuality = (root: string, third: string, fifth: string) => {
  const rootChroma = Note.chroma(root);
  const thirdChroma = Note.chroma(third);
  const fifthChroma = Note.chroma(fifth);
  if (rootChroma === null || thirdChroma === null || fifthChroma === null) return { suffix: "", romanCase: "upper" as const };
  const thirdInterval = (thirdChroma - rootChroma + 12) % 12;
  const fifthInterval = (fifthChroma - rootChroma + 12) % 12;
  if (thirdInterval === 3 && fifthInterval === 6) return { suffix: "dim", romanCase: "lower" as const };
  if (thirdInterval === 4 && fifthInterval === 8) return { suffix: "aug", romanCase: "upper" as const };
  if (thirdInterval === 3) return { suffix: "m", romanCase: "lower" as const };
  return { suffix: "", romanCase: "upper" as const };
};

const makeDefaultGraph = (context: MusicalContext) => {
  const scale = Scale.get(`${context.tonic} ${tonalModeName(context.mode)}`);
  const scaleNotes = scale.notes.length >= 7 ? scale.notes.slice(0, 7) : Scale.get(`${context.tonic} major`).notes.slice(0, 7);
  const harmonicFunctions: GraphHarmonicFunction[] = ["tonic", "predominant", "tonic", "predominant", "dominant", "tonic", "dominant"];
  const nodes: GraphChordNode[] = scaleNotes.map((root, index) => {
    const quality = triadQuality(root, scaleNotes[(index + 2) % 7], scaleNotes[(index + 4) % 7]);
    const romanBase = quality.romanCase === "lower" ? ROMAN[index].toLowerCase() : ROMAN[index];
    return {
      id: `degree-${index + 1}`,
      symbol: `${root}${quality.suffix}`,
      roman: `${romanBase}${quality.suffix === "dim" ? "°" : quality.suffix === "aug" ? "+" : ""}`,
      function: harmonicFunctions[index],
      x: POSITIONS[index].x,
      y: POSITIONS[index].y,
      detail: `${index + 1}${index === 0 ? "st" : index === 1 ? "nd" : index === 2 ? "rd" : "th"} degree`,
    };
  });
  const edges: GraphChordEdge[] = DEFAULT_EDGE_BLUEPRINTS.map(([from, to, label, strength], index) => ({
    id: `default-edge-${index}`,
    from: nodes[from].id,
    to: nodes[to].id,
    label,
    strength,
    kind: "functional",
  }));
  return { nodes, edges };
};

const chordIdentity = (symbol?: string | null) => {
  if (!symbol) return "";
  const chord = Chord.get(symbol.split("/")[0]);
  const root = chord.tonic || symbol.match(/^[A-G](?:#|b)?/)?.[0] || "";
  const chroma = Note.chroma(root);
  const minor = chord.type.toLowerCase().includes("minor") || /^[A-G](?:#|b)?m(?!aj)/.test(symbol);
  const diminished = chord.type.toLowerCase().includes("diminished") || /dim|°/.test(symbol);
  return `${chroma ?? "x"}:${diminished ? "dim" : minor ? "m" : "M"}`;
};

const coordinates = (node: GraphChordNode) => ({
  x: node.x <= 1 ? 70 + node.x * 860 : node.x,
  y: node.y <= 1 ? 45 + node.y * 430 : node.y,
});

export function HarmonyGraph({
  context,
  selectedChord = null,
  progression = [],
  suggestedChords = [],
  nodes: providedNodes,
  edges: providedEdges,
  onSelectChord,
  onInsertChord,
  className,
}: HarmonyGraphProps) {
  const clickTimer = useRef<number | null>(null);
  const defaults = makeDefaultGraph(context);
  const nodes = providedNodes?.length ? providedNodes : defaults.nodes;
  const edges = providedEdges?.length ? providedEdges : defaults.edges;
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const nodeByIdentity = new Map(nodes.map((node) => [chordIdentity(node.symbol), node]));
  const selectedIdentity = chordIdentity(selectedChord);
  const suggestedIdentities = new Set(suggestedChords.map(chordIdentity));
  const progressionNodes = progression
    .map((symbol) => nodeByIdentity.get(chordIdentity(symbol)))
    .filter((node): node is GraphChordNode => Boolean(node));

  const activate = (event: KeyboardEvent<SVGGElement>, symbol: string) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.shiftKey) onInsertChord?.(symbol);
    else onSelectChord?.(symbol);
  };

  useEffect(() => () => {
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
  }, []);

  const selectAfterClickWindow = (symbol: string) => {
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => {
      onSelectChord?.(symbol);
      clickTimer.current = null;
    }, 180);
  };

  const insertWithoutSingleClick = (symbol: string) => {
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    clickTimer.current = null;
    onInsertChord?.(symbol);
  };

  const functionClass = (harmonicFunction: GraphHarmonicFunction) => {
    switch (harmonicFunction) {
      case "tonic":
        return styles.graphNodeTonic;
      case "predominant":
        return styles.graphNodePredominant;
      case "dominant":
        return styles.graphNodeDominant;
      default:
        return styles.graphNodeChromatic;
    }
  };

  return (
    <section className={joinClasses(styles.visualizer, className)} aria-label="Harmony relationship graph">
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <p className={styles.eyebrow}>Relationship map</p>
          <h2 className={styles.title}>Harmony graph</h2>
          <p className={styles.subtitle}>Functional paths reveal stable, preparatory, and tension chords.</p>
        </div>
        <span className={styles.contextBadge}>{selectedChord || `${context.tonic} ${context.mode}`}</span>
      </header>

      <div className={styles.canvas}>
        <svg className={styles.svg} viewBox="0 0 1000 520" role="group" aria-labelledby="graph-title graph-description">
          <title id="graph-title">Harmony graph in {context.tonic} {context.mode}</title>
          <desc id="graph-description">Chord nodes grouped by harmonic function with lines showing common movement.</desc>
          <rect className={styles.graphFrame} x="5" y="5" width="990" height="510" rx="7" />
          <text className={styles.graphColumnLabel} x="190" y="34">Departure</text>
          <text className={styles.graphColumnLabel} x="500" y="34">Home</text>
          <text className={styles.graphColumnLabel} x="810" y="34">Tension</text>

          <g aria-label="Harmonic relationships">
            {edges.map((edge, index) => {
              const source = nodeById.get(edge.from);
              const target = nodeById.get(edge.to);
              if (!source || !target) return null;
              const from = coordinates(source);
              const to = coordinates(target);
              const midpoint = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
              return (
                <g key={edge.id || `${edge.from}-${edge.to}-${index}`}>
                  <line
                    className={joinClasses(
                      styles.graphEdge,
                      (edge.strength ?? 0.5) >= 0.75 && styles.graphEdgeStrong,
                      edge.kind === "suggested" && styles.graphEdgeSuggested,
                    )}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    opacity={0.42 + Math.min(1, Math.max(0, edge.strength ?? 0.5)) * 0.48}
                  />
                  {edge.label && <text className={styles.graphEdgeLabel} x={midpoint.x} y={midpoint.y - 7}>{edge.label}</text>}
                </g>
              );
            })}
          </g>

          {progressionNodes.length > 1 && (
            <g aria-label="Current progression route">
              {progressionNodes.slice(0, -1).map((node, index) => {
                const from = coordinates(node);
                const to = coordinates(progressionNodes[index + 1]);
                return (
                  <line
                    key={`route-${index}-${node.id}`}
                    className={styles.graphEdgeProgression}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                  />
                );
              })}
            </g>
          )}

          <g aria-label="Chords">
            {nodes.map((node) => {
              const point = coordinates(node);
              const selected = chordIdentity(node.symbol) === selectedIdentity;
              const suggested = suggestedIdentities.has(chordIdentity(node.symbol));
              return (
                <g
                  key={node.id}
                  className={joinClasses(
                    styles.graphNode,
                    functionClass(node.function),
                    suggested && styles.graphNodeSuggested,
                    selected && styles.graphNodeSelected,
                  )}
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.symbol}, ${node.roman || node.function}, ${node.function}${selected ? ", selected" : ""}`}
                  onClick={() => selectAfterClickWindow(node.symbol)}
                  onDoubleClick={() => insertWithoutSingleClick(node.symbol)}
                  onKeyDown={(event) => activate(event, node.symbol)}
                >
                  <title>{node.detail || `${node.function} function`}</title>
                  <circle className={styles.graphNodeCircle} cx={point.x} cy={point.y} r="49" />
                  <text className={styles.graphNodeSymbol} x={point.x} y={point.y - 2}>{node.symbol}</text>
                  <text className={styles.graphNodeMeta} x={point.x} y={point.y + 17}>{node.roman || node.function}</text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      <footer className={styles.legend}>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchTonic)} />Tonic</span>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchPredominant)} />Predominant</span>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchDominant)} />Dominant</span>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchChromatic)} />Chromatic</span>
        <span className={styles.hint}>Double-click a node to insert it</span>
      </footer>
    </section>
  );
}
