// Git conflict markers — exactly 7 chars, label captured in group 1
const MARKER_OURS   = /^<{7} (.+)$/;  // <<<<<<< HEAD
const MARKER_BASE   = /^\|{7} (.+)$/; // ||||||| base  (diff3 only)
const MARKER_SEP    = /^={7}$/;       // =======
const MARKER_THEIRS = /^>{7} (.+)$/;  // >>>>>>> branch-name

export type LineType =
  | "normal"
  | "ours"
  | "base"
  | "theirs"
  | "marker-ours"
  | "marker-base"
  | "marker-sep"
  | "marker-theirs";

export interface ParsedLine {
  lineNumber: number; // 0-based
  content: string;
  type: LineType;
  blockIndex?: number;
}

export interface ConflictBlock {
  index: number;

  markerOursLine: number;
  markerBaseLine?: number; // diff3 only
  markerSepLine: number;
  markerTheirsLine: number;

  oursLabel: string;
  baseLabel?: string;
  theirsLabel: string;

  ours: string[];
  base?: string[];  // diff3 only
  theirs: string[];
}

export interface ParseResult {
  blocks: ConflictBlock[];
  lines: ParsedLine[];
  hasConflicts: boolean;
}

type ParserState = "normal" | "ours" | "base" | "theirs";

export function parseConflictFile(content: string): ParseResult {
  const rawLines = content.split("\n");
  const lines: ParsedLine[] = [];
  const blocks: ConflictBlock[] = [];

  let state: ParserState = "normal";
  let current: Partial<ConflictBlock> | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];

    if (state === "normal") {
      const m = MARKER_OURS.exec(line);
      if (m) {
        current = { index: blocks.length, markerOursLine: i, oursLabel: m[1].trim(), ours: [] };
        lines.push({ lineNumber: i, content: line, type: "marker-ours", blockIndex: current.index });
        state = "ours";
        continue;
      }
      lines.push({ lineNumber: i, content: line, type: "normal" });
      continue;
    }

    if (state === "ours") {
      const mBase = MARKER_BASE.exec(line);
      const mSep  = MARKER_SEP.exec(line);
      if (mBase) {
        current!.markerBaseLine = i;
        current!.baseLabel = mBase[1].trim();
        current!.base = [];
        lines.push({ lineNumber: i, content: line, type: "marker-base", blockIndex: current!.index });
        state = "base";
        continue;
      }
      if (mSep) {
        current!.markerSepLine = i;
        current!.theirs = [];
        lines.push({ lineNumber: i, content: line, type: "marker-sep", blockIndex: current!.index });
        state = "theirs";
        continue;
      }
      current!.ours!.push(line);
      lines.push({ lineNumber: i, content: line, type: "ours", blockIndex: current!.index });
      continue;
    }

    if (state === "base") {
      const mSep = MARKER_SEP.exec(line);
      if (mSep) {
        current!.markerSepLine = i;
        current!.theirs = [];
        lines.push({ lineNumber: i, content: line, type: "marker-sep", blockIndex: current!.index });
        state = "theirs";
        continue;
      }
      current!.base!.push(line);
      lines.push({ lineNumber: i, content: line, type: "base", blockIndex: current!.index });
      continue;
    }

    if (state === "theirs") {
      const mTheirs = MARKER_THEIRS.exec(line);
      if (mTheirs) {
        current!.markerTheirsLine = i;
        current!.theirsLabel = mTheirs[1].trim();
        lines.push({ lineNumber: i, content: line, type: "marker-theirs", blockIndex: current!.index });
        blocks.push(current as ConflictBlock);
        current = null;
        state = "normal";
        continue;
      }
      current!.theirs!.push(line);
      lines.push({ lineNumber: i, content: line, type: "theirs", blockIndex: current!.index });
      continue;
    }
  }

  return { blocks, lines, hasConflicts: blocks.length > 0 };
}

/**
 * Replaces a conflict block with the resolved lines and returns the full file content.
 * All lines belonging to the block (markers included) are dropped and replaced at once.
 */
export function resolveBlock(
  lines: ParsedLine[],
  blockIndex: number,
  resolution: string[]
): string {
  const result: string[] = [];
  let inserted = false;

  for (const l of lines) {
    if (l.blockIndex === blockIndex) {
      if (!inserted) {
        result.push(...resolution);
        inserted = true;
      }
      // skip every line of the block (content + markers)
      continue;
    }
    result.push(l.content);
  }

  // blockIndex not found — return original content unchanged
  if (!inserted) {
    return lines.map((l) => l.content).join("\n");
  }

  return result.join("\n");
}
