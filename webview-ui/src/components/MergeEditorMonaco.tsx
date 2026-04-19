import { useRef, useEffect, useMemo, useState, useCallback } from "react";
import * as monaco from "monaco-editor";
import type { ConflictSession, ParseResult } from "../types";
import { Toolbar } from "./Toolbar";
import { FileBar } from "./FileBar";
import { Footer } from "./Footer";
import { Minimap } from "./Minimap";
import { Toast } from "./Toast";
import { vscode } from "../vscode";

// ─── Types ───────────────────────────────────────────────────────────────────

interface ConflictRange {
  blockIndex: number;
  startLine: number; // 0-based in this panel's content
  endLine: number; // 0-based, inclusive
}

interface WordDiffSpan {
  blockIndex: number;
  line: number; // 0-based line in the panel
  startColumn: number; // 1-based (Monaco uses 1-based columns)
  endColumn: number; // 1-based, exclusive
}

// ─── Resolution model ─────────────────────────────────────────────────────────

/** A resolution's "kind" tracks *how* a conflict was resolved so the gutters
 *  can offer progressive refinements ("you accepted left — want to combine
 *  right too, or dismiss it entirely?"). Lines are what actually lands in the
 *  result file. */
type ResolutionKind =
  | "left" // left accepted; right decision still pending
  | "right" // right accepted; left decision still pending
  | "both" // both sides combined
  | "left-final" // decided: left only (right was dismissed)
  | "right-final" // decided: right only (left was dismissed)
  | "rejected"; // decided: neither side (empty)

interface Resolution {
  kind: ResolutionKind;
  lines: string[];
}

// ─── Fuzzy LCS-based smart merge ──────────────────────────────────────────────

function commonPrefixLen(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

function commonSuffixLen(a: string, b: string, reservedPrefix: number): number {
  const n = Math.min(a.length, b.length) - reservedPrefix;
  let i = 0;
  while (
    i < n &&
    a.charCodeAt(a.length - 1 - i) === b.charCodeAt(b.length - 1 - i)
  )
    i++;
  return i;
}

/** Two lines are considered "similar enough" to be treated as the same line
 *  during merging when they share a large prefix+suffix relative to their
 *  length. This catches cases like a function signature being extended with
 *  extra parameters — LCS on the raw strings would see them as unrelated.
 *
 *  Conservative thresholds: at least 10 shared chars AND the shared portion
 *  covers >=50% of the shorter line. Very short lines (</8 chars) must match
 *  exactly. */
function similarLines(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.trim() === "" || b.trim() === "") return false;
  const minLen = Math.min(a.length, b.length);
  if (minLen < 8) return false;
  const prefix = commonPrefixLen(a, b);
  const suffix = commonSuffixLen(a, b, prefix);
  const shared = prefix + suffix;
  return shared >= 10 && shared * 2 >= minLen;
}

/** Pick the more informative of two similar lines — the longer one, which is
 *  typically the "additive" version (e.g. a signature with more parameters). */
function preferredMatch(a: string, b: string): string {
  return a.length >= b.length ? a : b;
}

/** Fuzzy LCS: like classic LCS but treats "similar" lines as equal. */
function fuzzyLcsPositions(
  a: string[],
  b: string[],
): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array(m + 1).fill(0),
  );
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = similarLines(a[i - 1], b[j - 1])
        ? dp[i - 1][j - 1] + 1
        : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const matches: Array<[number, number]> = [];
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (similarLines(a[i - 1], b[j - 1])) {
      matches.unshift([i - 1, j - 1]);
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }
  return matches;
}

/** Merge two sides using fuzzy LCS. Lines identical or near-identical on both
 *  sides appear once (preferring the longer/more informative version). Lines
 *  unique to each side are interleaved at divergence points; `firstSide`
 *  controls which side's unique lines come first. */
function lcsMerge(
  ours: string[],
  theirs: string[],
  firstSide: "left" | "right",
): string[] {
  const matches = fuzzyLcsPositions(ours, theirs);
  const out: string[] = [];
  let prevO = 0;
  let prevT = 0;

  const flushUnique = (oEnd: number, tEnd: number) => {
    const oursSlice = ours.slice(prevO, oEnd);
    const theirsSlice = theirs.slice(prevT, tEnd);
    if (firstSide === "left") {
      out.push(...oursSlice, ...theirsSlice);
    } else {
      out.push(...theirsSlice, ...oursSlice);
    }
  };

  for (const [oi, ti] of matches) {
    flushUnique(oi, ti);
    out.push(preferredMatch(ours[oi], theirs[ti]));
    prevO = oi + 1;
    prevT = ti + 1;
  }
  flushUnique(ours.length, theirs.length);
  return out;
}

/** Compute the gutter state for a single block, from the perspective of one side. */
function gutterState(
  kind: ResolutionKind | undefined,
  side: "left" | "right",
): "accept" | "accepted" | "dismissed" | "combine-or-dismiss" | "rejected" {
  if (!kind) return "accept";
  if (kind === "rejected") return "rejected";
  if (kind === "both") return "accepted";

  const thisAccepted =
    (side === "left" && (kind === "left" || kind === "left-final")) ||
    (side === "right" && (kind === "right" || kind === "right-final"));
  if (thisAccepted) return "accepted";

  const thisDismissed =
    (side === "left" && kind === "right-final") ||
    (side === "right" && kind === "left-final");
  if (thisDismissed) return "dismissed";

  // Kind is "left" (pending right) and side=right, or kind="right" and side=left
  return "combine-or-dismiss";
}

// ─── Content builders ─────────────────────────────────────────────────────────

function buildSideContent(data: ParseResult, side: "ours" | "theirs") {
  const lines: string[] = [];
  const conflicts: ConflictRange[] = [];
  const seen = new Set<number>();

  for (const line of data.lines) {
    if (line.type === "normal") {
      lines.push(line.content);
    } else if (line.type === "marker-ours" && !seen.has(line.blockIndex!)) {
      const block = data.blocks[line.blockIndex!];
      seen.add(block.index);
      const start = lines.length;
      lines.push(...(side === "ours" ? block.ours : block.theirs));
      conflicts.push({
        blockIndex: block.index,
        startLine: start,
        endLine: lines.length - 1,
      });
    }
  }

  return { content: lines.join("\n"), conflicts };
}

function buildResultContent(
  data: ParseResult,
  resolutions: Map<number, Resolution>,
) {
  const lines: string[] = [];
  const unresolvedConflicts: ConflictRange[] = [];
  const seen = new Set<number>();

  for (const line of data.lines) {
    if (line.type === "normal") {
      lines.push(line.content);
    } else if (line.type === "marker-ours" && !seen.has(line.blockIndex!)) {
      const block = data.blocks[line.blockIndex!];
      seen.add(block.index);
      const start = lines.length;
      const resolution = resolutions.get(block.index);
      lines.push(...(resolution ? resolution.lines : block.ours));
      if (!resolution) {
        unresolvedConflicts.push({
          blockIndex: block.index,
          startLine: start,
          endLine: lines.length - 1,
        });
      }
    }
  }

  return { content: lines.join("\n"), unresolvedConflicts };
}

// ─── Word-level diff ──────────────────────────────────────────────────────────

/** Split a line into tokens preserving separators (so joining reproduces the input). */
function tokenize(line: string): string[] {
  return line.split(/(\W+)/g).filter((t) => t.length > 0);
}

/** Compute differing token ranges for a pair of lines on both sides.
 *  Strategy: trim common prefix/suffix tokens, the remaining middle is "different". */
function diffLinePair(
  oursLine: string,
  theirsLine: string,
): { oursRange: [number, number] | null; theirsRange: [number, number] | null } {
  if (oursLine === theirsLine) return { oursRange: null, theirsRange: null };

  const a = tokenize(oursLine);
  const b = tokenize(theirsLine);

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;

  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const lenA = a.slice(0, start).join("").length;
  const lenB = b.slice(0, start).join("").length;
  const lenAEnd = a.slice(0, endA).join("").length;
  const lenBEnd = b.slice(0, endB).join("").length;

  return {
    oursRange: endA > start ? [lenA, lenAEnd] : null,
    theirsRange: endB > start ? [lenB, lenBEnd] : null,
  };
}

function buildWordDiffs(
  data: ParseResult,
  oursConflicts: ConflictRange[],
  theirsConflicts: ConflictRange[],
): { oursSpans: WordDiffSpan[]; theirsSpans: WordDiffSpan[] } {
  const oursSpans: WordDiffSpan[] = [];
  const theirsSpans: WordDiffSpan[] = [];

  for (const block of data.blocks) {
    const oursRange = oursConflicts.find((c) => c.blockIndex === block.index);
    const theirsRange = theirsConflicts.find(
      (c) => c.blockIndex === block.index,
    );
    if (!oursRange || !theirsRange) continue;

    const pairCount = Math.min(block.ours.length, block.theirs.length);
    for (let i = 0; i < pairCount; i++) {
      const { oursRange: or, theirsRange: tr } = diffLinePair(
        block.ours[i],
        block.theirs[i],
      );
      if (or) {
        oursSpans.push({
          blockIndex: block.index,
          line: oursRange.startLine + i,
          startColumn: or[0] + 1,
          endColumn: or[1] + 1,
        });
      }
      if (tr) {
        theirsSpans.push({
          blockIndex: block.index,
          line: theirsRange.startLine + i,
          startColumn: tr[0] + 1,
          endColumn: tr[1] + 1,
        });
      }
    }
  }

  return { oursSpans, theirsSpans };
}

// ─── Theme ────────────────────────────────────────────────────────────────────

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
}

function getVsCodeTheme(): string {
  const cls = document.body.classList;
  if (cls.contains("vscode-high-contrast-light")) return "hc-light";
  if (cls.contains("vscode-high-contrast")) return "hc-black";
  if (cls.contains("vscode-light")) return "vs";
  return "vs-dark";
}

function defineVscodeTheme(): string {
  const base = getVsCodeTheme() as "vs" | "vs-dark" | "hc-black" | "hc-light";
  const bg = cssVar("--vscode-editor-background");
  const fg = cssVar("--vscode-editor-foreground");

  monaco.editor.defineTheme("vscode-match", {
    base,
    inherit: true,
    rules: [],
    colors: {
      ...(bg ? { "editor.background": bg } : {}),
      ...(fg ? { "editor.foreground": fg } : {}),
    },
  });
  return "vscode-match";
}

// ─── Gutter (accept buttons) ──────────────────────────────────────────────────

interface ConflictGutterProps {
  editor: monaco.editor.IStandaloneCodeEditor | null;
  conflicts: ConflictRange[];
  side: "left" | "right";
  resolutions: Map<number, Resolution>;
  onAccept: (blockIndex: number) => void;
  onCombine: (blockIndex: number) => void;
  onDismiss: (blockIndex: number) => void;
  onUndo: (blockIndex: number) => void;
}

function ConflictGutter({
  editor,
  conflicts,
  side,
  resolutions,
  onAccept,
  onCombine,
  onDismiss,
  onUndo,
}: ConflictGutterProps) {
  const [positions, setPositions] = useState<
    { blockIndex: number; top: number }[]
  >([]);

  useEffect(() => {
    if (!editor) return;

    const update = () => {
      setPositions(
        conflicts.flatMap((c) => {
          const start = editor.getScrolledVisiblePosition({
            lineNumber: c.startLine + 1,
            column: 1,
          });
          const end = editor.getScrolledVisiblePosition({
            lineNumber: c.endLine + 1,
            column: 1,
          });
          if (!start && !end) return [];
          const top =
            start && end ? (start.top + end.top) / 2 : (start ?? end)!.top;
          return [{ blockIndex: c.blockIndex, top }];
        }),
      );
    };

    update();
    const d1 = editor.onDidScrollChange(update);
    const d2 = editor.onDidLayoutChange(update);
    return () => {
      d1.dispose();
      d2.dispose();
    };
  }, [editor, conflicts]);

  const acceptGlyph = side === "left" ? "»" : "«";

  return (
    <div className="conflict-gutter">
      {positions.map(({ blockIndex, top }) => {
        const kind = resolutions.get(blockIndex)?.kind;
        const state = gutterState(kind, side);

        if (state === "accept") {
          return (
            <button
              key={blockIndex}
              className={`gutter-btn gutter-${side}`}
              style={{ top }}
              onClick={() => onAccept(blockIndex)}
              title={
                side === "left"
                  ? "Accept left → result"
                  : "Accept right → result"
              }
            >
              {acceptGlyph}
            </button>
          );
        }

        if (state === "accepted") {
          return (
            <button
              key={blockIndex}
              className={`gutter-btn gutter-${side} is-on`}
              style={{ top }}
              onClick={() => onUndo(blockIndex)}
              title="Accepted — click to undo"
            >
              ✓
            </button>
          );
        }

        if (state === "dismissed") {
          return (
            <button
              key={blockIndex}
              className={`gutter-btn gutter-${side} is-dismissed`}
              style={{ top }}
              onClick={() => onUndo(blockIndex)}
              title="Dismissed — click to undo"
            >
              ×
            </button>
          );
        }

        if (state === "rejected") {
          return (
            <button
              key={blockIndex}
              className={`gutter-btn gutter-${side} is-rejected`}
              style={{ top }}
              onClick={() => onUndo(blockIndex)}
              title="Rejected — click to undo"
            >
              ⊘
            </button>
          );
        }

        // combine-or-dismiss: the other side was accepted and awaits our decision
        return (
          <div key={blockIndex} className="gutter-group" style={{ top }}>
            <button
              className={`gutter-btn gutter-combine`}
              onClick={() => onCombine(blockIndex)}
              title="Combine — keep both sides"
            >
              +
            </button>
            <button
              className={`gutter-btn gutter-reject`}
              onClick={() => onDismiss(blockIndex)}
              title={`Dismiss ${side} — keep the other side only`}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ─── Editor options ───────────────────────────────────────────────────────────

const BASE_OPTIONS: monaco.editor.IStandaloneEditorConstructionOptions = {
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  wordWrap: "off",
  renderLineHighlight: "none",
  lineNumbers: "on",
  glyphMargin: false,
  folding: false,
  fontSize: 13,
  fontFamily: 'Consolas, "Courier New", monospace',
  scrollbar: { vertical: "auto", horizontal: "auto", verticalScrollbarSize: 6 },
  overviewRulerLanes: 2,
  lineDecorationsWidth: 5,
  padding: { top: 0 },
};

// ─── Main component ───────────────────────────────────────────────────────────

export function MergeEditorMonaco({ session }: { session: ConflictSession }) {
  const { data, fileName, languageId } = session;
  const [resolutions, setResolutions] = useState(
    new Map<number, Resolution>(),
  );
  const [activeConflictIndex, setActiveConflictIndex] = useState(0);
  const [highlightWords, setHighlightWords] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [scrollRatio, setScrollRatio] = useState(0);
  const [viewportRatio, setViewportRatio] = useState(0.2);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 1600);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // DOM containers
  const oursContainer = useRef<HTMLDivElement>(null);
  const resultContainer = useRef<HTMLDivElement>(null);
  const theirsContainer = useRef<HTMLDivElement>(null);

  // Monaco instances
  const oursEditorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(
    null,
  );
  const resultEditorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(
    null,
  );
  const theirsEditorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(
    null,
  );

  const [oursEditorState, setOursEditorState] =
    useState<monaco.editor.IStandaloneCodeEditor | null>(null);
  const [theirsEditorState, setTheirsEditorState] =
    useState<monaco.editor.IStandaloneCodeEditor | null>(null);

  const decoCollections = useRef<
    [
      monaco.editor.IEditorDecorationsCollection | null,
      monaco.editor.IEditorDecorationsCollection | null,
      monaco.editor.IEditorDecorationsCollection | null,
    ]
  >([null, null, null]);
  const wordDecoCollections = useRef<
    [
      monaco.editor.IEditorDecorationsCollection | null,
      monaco.editor.IEditorDecorationsCollection | null,
    ]
  >([null, null]);
  const syncingRef = useRef(false);

  const oursData = useMemo(() => buildSideContent(data, "ours"), [data]);
  const theirsData = useMemo(() => buildSideContent(data, "theirs"), [data]);
  const resultData = useMemo(
    () => buildResultContent(data, resolutions),
    [data, resolutions],
  );
  const wordDiffs = useMemo(
    () => buildWordDiffs(data, oursData.conflicts, theirsData.conflicts),
    [data, oursData.conflicts, theirsData.conflicts],
  );

  const totalConflicts = data.blocks.length;
  const resolvedCount = resolutions.size;
  const oursLabel = data.blocks[0]?.oursLabel ?? "LOCAL";
  const theirsLabel = data.blocks[0]?.theirsLabel ?? "REMOTE";

  // ── Create editors once on mount ──────────────────────────────────────────
  useEffect(() => {
    if (
      !oursContainer.current ||
      !resultContainer.current ||
      !theirsContainer.current
    )
      return;

    const theme = defineVscodeTheme();

    const opts: monaco.editor.IStandaloneEditorConstructionOptions = {
      ...BASE_OPTIONS,
      language: languageId || "plaintext",
      theme,
    };

    const oursEd = monaco.editor.create(oursContainer.current, {
      ...opts,
      value: oursData.content,
      readOnly: true,
    });
    const resultEd = monaco.editor.create(resultContainer.current, {
      ...opts,
      value: resultData.content,
      readOnly: false,
    });
    const theirsEd = monaco.editor.create(theirsContainer.current, {
      ...opts,
      value: theirsData.content,
      readOnly: true,
    });

    oursEditorRef.current = oursEd;
    resultEditorRef.current = resultEd;
    theirsEditorRef.current = theirsEd;
    setOursEditorState(oursEd);
    setTheirsEditorState(theirsEd);

    const sync = (
      src: monaco.editor.IStandaloneCodeEditor,
      targets: monaco.editor.IStandaloneCodeEditor[],
    ) =>
      src.onDidScrollChange((e) => {
        if (syncingRef.current) return;
        syncingRef.current = true;
        targets.forEach((t) => t.setScrollTop(e.scrollTop));
        syncingRef.current = false;
      });
    sync(oursEd, [resultEd, theirsEd]);
    sync(resultEd, [oursEd, theirsEd]);
    sync(theirsEd, [oursEd, resultEd]);

    // Track scroll state of the result pane for the minimap viewport
    const updateMinimapViewport = () => {
      const scrollTop = resultEd.getScrollTop();
      const scrollHeight = resultEd.getScrollHeight();
      const layout = resultEd.getLayoutInfo();
      const visible = layout.height;
      const max = scrollHeight - visible;
      setScrollRatio(max > 0 ? scrollTop / max : 0);
      setViewportRatio(scrollHeight > 0 ? visible / scrollHeight : 1);
    };
    updateMinimapViewport();
    const mmScroll = resultEd.onDidScrollChange(updateMinimapViewport);
    const mmLayout = resultEd.onDidLayoutChange(updateMinimapViewport);
    const mmContent = resultEd.onDidChangeModelContent(updateMinimapViewport);

    const observer = new ResizeObserver(() => {
      oursEd.layout();
      resultEd.layout();
      theirsEd.layout();
    });
    [oursContainer, resultContainer, theirsContainer].forEach((r) => {
      if (r.current) observer.observe(r.current);
    });

    return () => {
      observer.disconnect();
      mmScroll.dispose();
      mmLayout.dispose();
      mmContent.dispose();
      oursEd.dispose();
      resultEd.dispose();
      theirsEd.dispose();
      decoCollections.current = [null, null, null];
      wordDecoCollections.current = [null, null];
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Update result model + line-level decorations ──────────────────────────
  useEffect(() => {
    const resultEd = resultEditorRef.current;
    if (!resultEd) return;

    const model = resultEd.getModel();
    if (model && model.getValue() !== resultData.content) {
      model.setValue(resultData.content);
    }

    const oursEd = oursEditorRef.current;
    const theirsEd = theirsEditorRef.current;
    if (!oursEd || !theirsEd) return;

    const toDecorations = (
      conflicts: ConflictRange[],
      cls: string,
      rulerColor: string,
    ): monaco.editor.IModelDeltaDecoration[] =>
      conflicts.flatMap((c) => [
        // Whole-range background + left strip
        {
          range: new monaco.Range(c.startLine + 1, 1, c.endLine + 1, 1),
          options: {
            isWholeLine: true,
            className: cls,
            linesDecorationsClassName: `${cls}-strip`,
            overviewRulerColor: rulerColor,
            overviewRulerLane: monaco.editor.OverviewRulerLane.Left,
          },
        },
        // First line — top border
        {
          range: new monaco.Range(c.startLine + 1, 1, c.startLine + 1, 1),
          options: { isWholeLine: true, className: `${cls}-top` },
        },
        // Last line — bottom border
        {
          range: new monaco.Range(c.endLine + 1, 1, c.endLine + 1, 1),
          options: { isWholeLine: true, className: `${cls}-bottom` },
        },
      ]);

    const apply = (
      col: monaco.editor.IEditorDecorationsCollection | null,
      ed: monaco.editor.IStandaloneCodeEditor,
      decorations: monaco.editor.IModelDeltaDecoration[],
    ): monaco.editor.IEditorDecorationsCollection => {
      if (col) {
        col.set(decorations);
        return col;
      }
      return ed.createDecorationsCollection(decorations);
    };

    decoCollections.current[0] = apply(
      decoCollections.current[0],
      oursEd,
      toDecorations(oursData.conflicts, "deco-ours", "#3e7bbd"),
    );
    decoCollections.current[2] = apply(
      decoCollections.current[2],
      theirsEd,
      toDecorations(theirsData.conflicts, "deco-theirs", "#bc9b50"),
    );
    decoCollections.current[1] = apply(
      decoCollections.current[1],
      resultEd,
      toDecorations(
        resultData.unresolvedConflicts,
        "deco-unresolved",
        "#cc633b",
      ),
    );
  }, [oursData, theirsData, resultData]);

  // ── Word-level decorations (toggle with highlightWords) ───────────────────
  useEffect(() => {
    const oursEd = oursEditorRef.current;
    const theirsEd = theirsEditorRef.current;
    if (!oursEd || !theirsEd) return;

    const toWordDecos = (
      spans: WordDiffSpan[],
      cls: string,
    ): monaco.editor.IModelDeltaDecoration[] =>
      spans.map((s) => ({
        range: new monaco.Range(
          s.line + 1,
          s.startColumn,
          s.line + 1,
          s.endColumn,
        ),
        options: { className: cls, inlineClassName: cls },
      }));

    const apply = (
      col: monaco.editor.IEditorDecorationsCollection | null,
      ed: monaco.editor.IStandaloneCodeEditor,
      decorations: monaco.editor.IModelDeltaDecoration[],
    ): monaco.editor.IEditorDecorationsCollection => {
      if (col) {
        col.set(decorations);
        return col;
      }
      return ed.createDecorationsCollection(decorations);
    };

    if (highlightWords) {
      wordDecoCollections.current[0] = apply(
        wordDecoCollections.current[0],
        oursEd,
        toWordDecos(wordDiffs.oursSpans, "deco-word-ours"),
      );
      wordDecoCollections.current[1] = apply(
        wordDecoCollections.current[1],
        theirsEd,
        toWordDecos(wordDiffs.theirsSpans, "deco-word-theirs"),
      );
    } else {
      wordDecoCollections.current[0]?.clear();
      wordDecoCollections.current[1]?.clear();
    }
  }, [wordDiffs, highlightWords]);

  // ── Resolution handlers ───────────────────────────────────────────────────

  /** Initial accept on an unresolved block. Leaves the "other" side pending so
   *  the user can still combine or dismiss it. */
  const accept = useCallback(
    (blockIndex: number, side: "ours" | "theirs") => {
      const block = data.blocks[blockIndex];
      setResolutions((prev) => {
        const next = new Map(prev);
        next.set(blockIndex, {
          kind: side === "ours" ? "left" : "right",
          lines: side === "ours" ? block.ours : block.theirs,
        });
        return next;
      });
      setActiveConflictIndex(blockIndex);
      showToast(`Accepted ${side === "ours" ? "left" : "right"}`);
    },
    [data.blocks, showToast],
  );

  /** Combine both sides. Uses LCS-based merge so lines identical on both sides
   *  (closing braces, shared return statements, etc.) appear once rather than
   *  twice. Order at divergence points follows whichever side was accepted
   *  first. */
  const combine = useCallback(
    (blockIndex: number) => {
      const block = data.blocks[blockIndex];
      setResolutions((prev) => {
        const cur = prev.get(blockIndex);
        const firstSide = cur?.kind === "right" ? "right" : "left";
        const merged = lcsMerge(block.ours, block.theirs, firstSide);
        const next = new Map(prev);
        next.set(blockIndex, { kind: "both", lines: merged });
        return next;
      });
      setActiveConflictIndex(blockIndex);
      showToast("Combined both sides");
    },
    [data.blocks, showToast],
  );

  /** Dismiss one side and finalise. `keepSide` is the side that stays in the
   *  result; the other is dropped. */
  const dismiss = useCallback(
    (blockIndex: number, keepSide: "left" | "right") => {
      const block = data.blocks[blockIndex];
      setResolutions((prev) => {
        const next = new Map(prev);
        next.set(blockIndex, {
          kind: keepSide === "left" ? "left-final" : "right-final",
          lines: keepSide === "left" ? block.ours : block.theirs,
        });
        return next;
      });
      setActiveConflictIndex(blockIndex);
      showToast(`Kept ${keepSide} only`);
    },
    [data.blocks, showToast],
  );

  /** Undo a block's resolution back to unresolved. */
  const undo = useCallback(
    (blockIndex: number) => {
      setResolutions((prev) => {
        const next = new Map(prev);
        next.delete(blockIndex);
        return next;
      });
      setActiveConflictIndex(blockIndex);
      showToast("Undid");
    },
    [showToast],
  );

  const acceptAllLeft = useCallback(() => {
    setResolutions(() => {
      const next = new Map<number, Resolution>();
      for (const b of data.blocks)
        next.set(b.index, { kind: "left-final", lines: b.ours });
      return next;
    });
    showToast("Accepted all left");
  }, [data.blocks, showToast]);

  const acceptAllRight = useCallback(() => {
    setResolutions(() => {
      const next = new Map<number, Resolution>();
      for (const b of data.blocks)
        next.set(b.index, { kind: "right-final", lines: b.theirs });
      return next;
    });
    showToast("Accepted all right");
  }, [data.blocks, showToast]);

  const acceptAllBoth = useCallback(() => {
    setResolutions(() => {
      const next = new Map<number, Resolution>();
      for (const b of data.blocks)
        next.set(b.index, {
          kind: "both",
          lines: lcsMerge(b.ours, b.theirs, "left"),
        });
      return next;
    });
    showToast("Accepted both (whole file)");
  }, [data.blocks, showToast]);

  const rejectAll = useCallback(() => {
    setResolutions(() => {
      const next = new Map<number, Resolution>();
      for (const b of data.blocks)
        next.set(b.index, { kind: "rejected", lines: [] });
      return next;
    });
    showToast("Rejected all changes");
  }, [data.blocks, showToast]);

  const resetAll = useCallback(() => {
    setResolutions(new Map());
    showToast("Reset");
  }, [showToast]);

  const applyMerge = useCallback(() => {
    const content =
      resultEditorRef.current?.getModel()?.getValue() ?? resultData.content;
    vscode.postMessage({ type: "apply", content });
  }, [resultData.content]);

  const cancelMerge = useCallback(() => {
    vscode.postMessage({ type: "cancel" });
  }, []);

  // ── Navigation ────────────────────────────────────────────────────────────
  const revealConflict = useCallback(
    (i: number) => {
      if (totalConflicts === 0) return;
      const idx = ((i % totalConflicts) + totalConflicts) % totalConflicts;
      setActiveConflictIndex(idx);

      const oursC = oursData.conflicts.find((c) => c.blockIndex === idx);
      const theirsC = theirsData.conflicts.find((c) => c.blockIndex === idx);
      const resultC =
        resultData.unresolvedConflicts.find((c) => c.blockIndex === idx) ??
        oursC;

      oursEditorRef.current?.revealLineNearTop(
        (oursC?.startLine ?? 0) + 1,
        monaco.editor.ScrollType.Smooth,
      );
      theirsEditorRef.current?.revealLineNearTop(
        (theirsC?.startLine ?? 0) + 1,
        monaco.editor.ScrollType.Smooth,
      );
      resultEditorRef.current?.revealLineNearTop(
        (resultC?.startLine ?? 0) + 1,
        monaco.editor.ScrollType.Smooth,
      );
    },
    [
      oursData.conflicts,
      theirsData.conflicts,
      resultData.unresolvedConflicts,
      totalConflicts,
    ],
  );

  const gotoNext = useCallback(
    () => revealConflict(activeConflictIndex + 1),
    [revealConflict, activeConflictIndex],
  );
  const gotoPrev = useCallback(
    () => revealConflict(activeConflictIndex - 1),
    [revealConflict, activeConflictIndex],
  );

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA")
      )
        return;
      if (e.key === "F7" && e.shiftKey) {
        e.preventDefault();
        gotoPrev();
      } else if (e.key === "F7") {
        e.preventDefault();
        gotoNext();
      } else if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        accept(activeConflictIndex, "ours");
      } else if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        accept(activeConflictIndex, "theirs");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gotoNext, gotoPrev, accept, activeConflictIndex]);

  const allDone = totalConflicts > 0 && resolvedCount === totalConflicts;
  const unresolvedCount = totalConflicts - resolvedCount;

  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div className="merge-editor">
      <FileBar
        fileName={fileName}
        oursLabel={oursLabel}
        theirsLabel={theirsLabel}
      />

      <Toolbar
        totalConflicts={totalConflicts}
        resolvedCount={resolvedCount}
        onPrev={gotoPrev}
        onNext={gotoNext}
        onAcceptAllLeft={acceptAllLeft}
        onAcceptAllRight={acceptAllRight}
        onAcceptAllBoth={acceptAllBoth}
        onRejectAll={rejectAll}
        highlightWords={highlightWords}
        onToggleHighlightWords={() => setHighlightWords((v) => !v)}
      />

      <div className="merge-headers">
        <div className="panel-header header-ours">
          <span className="panel-title">Left</span>
          <span className="panel-subtitle">{oursLabel}</span>
        </div>
        <div className="gutter-spacer" />
        <div className="panel-header header-result">
          <span className="panel-title">Result</span>
          <span className="panel-subtitle">
            {resolvedCount}/{totalConflicts} resolved
          </span>
        </div>
        <div className="gutter-spacer" />
        <div className="panel-header header-theirs">
          <span className="panel-title">Right</span>
          <span className="panel-subtitle">{theirsLabel}</span>
        </div>
      </div>

      <div className="editor-wrap">
        <div className="merge-panels">
          <div className="panel" ref={oursContainer} />

          <ConflictGutter
            editor={oursEditorState}
            conflicts={oursData.conflicts}
            side="left"
            resolutions={resolutions}
            onAccept={(i) => accept(i, "ours")}
            onCombine={combine}
            onDismiss={(i) => dismiss(i, "right")}
            onUndo={undo}
          />

          <div className="panel" ref={resultContainer} />

          <ConflictGutter
            editor={theirsEditorState}
            conflicts={theirsData.conflicts}
            side="right"
            resolutions={resolutions}
            onAccept={(i) => accept(i, "theirs")}
            onCombine={combine}
            onDismiss={(i) => dismiss(i, "left")}
            onUndo={undo}
          />

          <div className="panel" ref={theirsContainer} />
        </div>

        <Minimap
          data={data}
          resolutions={resolutions}
          activeConflictIndex={activeConflictIndex}
          onJump={revealConflict}
          scrollRatio={scrollRatio}
          viewportRatio={viewportRatio}
        />
      </div>

      <Footer
        unresolvedCount={unresolvedCount}
        allDone={allDone}
        onReset={resetAll}
        onCancel={cancelMerge}
        onApply={applyMerge}
      />

      {toast && <Toast message={toast} />}
    </div>
  );
}
