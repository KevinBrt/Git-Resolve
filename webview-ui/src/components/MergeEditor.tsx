import { useState } from "react";
import type { ParseResult, ConflictBlock } from "../types";

// ─── Segments ────────────────────────────────────────────────────────────────

type NormalSegment = { kind: "normal"; lines: Array<{ lineNumber: number; content: string }> };
type ConflictSegment = { kind: "conflict"; block: ConflictBlock };
type Segment = NormalSegment | ConflictSegment;

function buildSegments(data: ParseResult): Segment[] {
  const segments: Segment[] = [];
  let normalLines: NormalSegment["lines"] = [];

  for (const line of data.lines) {
    if (line.type === "normal") {
      normalLines.push({ lineNumber: line.lineNumber, content: line.content });
    } else if (line.type === "marker-ours") {
      if (normalLines.length > 0) {
        segments.push({ kind: "normal", lines: normalLines });
        normalLines = [];
      }
      segments.push({ kind: "conflict", block: data.blocks[line.blockIndex!] });
    }
    // marker-base, marker-sep, marker-theirs, ours, base, theirs — all handled by the block
  }

  if (normalLines.length > 0) segments.push({ kind: "normal", lines: normalLines });

  return segments;
}

// ─── Resolution state ─────────────────────────────────────────────────────────

type Resolution = { lines: string[]; side: "ours" | "theirs" };

// ─── Line component ───────────────────────────────────────────────────────────

function Line({ lineNumber, content, className = "" }: { lineNumber?: number; content: string; className?: string }) {
  return (
    <div className={`line ${className}`}>
      <span className="line-num">{lineNumber !== undefined ? lineNumber + 1 : ""}</span>
      <span className="line-content">{content || " "}</span>
    </div>
  );
}

// ─── Conflict block ───────────────────────────────────────────────────────────

function ConflictRow({
  block,
  resolution,
  onAcceptOurs,
  onAcceptTheirs,
}: {
  block: ConflictBlock;
  resolution: Resolution | undefined;
  onAcceptOurs: () => void;
  onAcceptTheirs: () => void;
}) {
  return (
    <div className="conflict-block">
      {/* Action bar */}
      <div className="conflict-actions">
        <button
          className={`btn-accept btn-ours ${resolution?.side === "ours" ? "active" : ""}`}
          onClick={onAcceptOurs}
        >
          Accept Ours
        </button>
        <span className="conflict-label">Conflict #{block.index + 1}</span>
        <button
          className={`btn-accept btn-theirs ${resolution?.side === "theirs" ? "active" : ""}`}
          onClick={onAcceptTheirs}
        >
          Accept Theirs
        </button>
      </div>

      {/* 3-column content */}
      <div className="conflict-content">
        {/* OURS */}
        <div className="conflict-col col-ours">
          {block.ours.map((content, j) => (
            <Line key={j} lineNumber={block.markerOursLine + 1 + j} content={content} />
          ))}
        </div>

        {/* RESULT */}
        <div className={`conflict-col col-result ${resolution ? "resolved" : "unresolved"}`}>
          {resolution ? (
            resolution.lines.map((content, j) => (
              <Line key={j} content={content} />
            ))
          ) : (
            <div className="unresolved-hint">Choose a version</div>
          )}
        </div>

        {/* THEIRS */}
        <div className="conflict-col col-theirs">
          {block.theirs.map((content, j) => (
            <Line key={j} lineNumber={block.markerSepLine + 1 + j} content={content} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Main editor ──────────────────────────────────────────────────────────────

export function MergeEditor({ data }: { data: ParseResult }) {
  const [resolutions, setResolutions] = useState<Map<number, Resolution>>(new Map());

  const segments = buildSegments(data);
  const unresolvedCount = data.blocks.length - resolutions.size;

  const oursLabel = data.blocks[0]?.oursLabel ?? "LOCAL";
  const theirsLabel = data.blocks[0]?.theirsLabel ?? "REMOTE";

  function accept(block: ConflictBlock, side: "ours" | "theirs") {
    setResolutions((prev) =>
      new Map(prev).set(block.index, { lines: side === "ours" ? block.ours : block.theirs, side })
    );
  }

  return (
    <div className="merge-editor">
      {/* Toolbar */}
      <div className="merge-toolbar">
        {unresolvedCount === 0 ? (
          <span className="all-resolved">All conflicts resolved</span>
        ) : (
          <span className="pending">{unresolvedCount} conflict{unresolvedCount > 1 ? "s" : ""} remaining</span>
        )}
      </div>

      {/* Column headers */}
      <div className="merge-headers">
        <div className="panel-header header-ours">{oursLabel}</div>
        <div className="panel-header header-result">RESULT</div>
        <div className="panel-header header-theirs">{theirsLabel}</div>
      </div>

      {/* Editor body */}
      <div className="merge-body">
        {segments.map((seg, i) => {
          if (seg.kind === "normal") {
            return seg.lines.map((line) => (
              <div key={`n-${line.lineNumber}`} className="normal-row">
                <Line lineNumber={line.lineNumber} content={line.content} />
                <Line lineNumber={line.lineNumber} content={line.content} />
                <Line lineNumber={line.lineNumber} content={line.content} />
              </div>
            ));
          }

          const { block } = seg;
          return (
            <ConflictRow
              key={`c-${i}`}
              block={block}
              resolution={resolutions.get(block.index)}
              onAcceptOurs={() => accept(block, "ours")}
              onAcceptTheirs={() => accept(block, "theirs")}
            />
          );
        })}
      </div>
    </div>
  );
}
