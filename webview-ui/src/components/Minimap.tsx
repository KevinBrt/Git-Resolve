import type { ParseResult } from "../types";

type MinimapStatus = "resolved" | "rejected" | "unresolved";

/** Minimap only cares whether a block is resolved, rejected, or unresolved —
 *  it doesn't need to track the full ResolutionKind taxonomy. */
interface MinimapResolution {
  kind: string;
  lines: string[];
}

interface MinimapProps {
  data: ParseResult;
  resolutions: Map<number, MinimapResolution>;
  activeConflictIndex: number;
  onJump: (blockIndex: number) => void;
  scrollRatio: number;
  viewportRatio: number;
}

function kindOf(resolution: MinimapResolution | undefined): MinimapStatus {
  if (resolution === undefined) return "unresolved";
  if (resolution.kind === "rejected") return "rejected";
  return "resolved";
}

export function Minimap({
  data,
  resolutions,
  activeConflictIndex,
  onJump,
  scrollRatio,
  viewportRatio,
}: MinimapProps) {
  // Build a weighted strip: each segment takes height proportional to line count.
  // Segments alternate between "common" chunks and "conflict" chunks.
  type Seg =
    | { kind: "common"; h: number; key: string }
    | {
        kind: "conflict";
        h: number;
        key: string;
        blockIndex: number;
        status: MinimapStatus;
      };

  const segs: Seg[] = [];
  let commonCount = 0;
  const seen = new Set<number>();

  for (const line of data.lines) {
    if (line.type === "normal") {
      commonCount++;
    } else if (line.type === "marker-ours" && !seen.has(line.blockIndex!)) {
      if (commonCount > 0) {
        segs.push({
          kind: "common",
          h: commonCount,
          key: `c-${segs.length}`,
        });
        commonCount = 0;
      }
      const block = data.blocks[line.blockIndex!];
      seen.add(block.index);
      const h = Math.max(block.ours.length, block.theirs.length, 1);
      segs.push({
        kind: "conflict",
        h,
        key: `b-${block.index}`,
        blockIndex: block.index,
        status: kindOf(resolutions.get(block.index)),
      });
    }
  }
  if (commonCount > 0) {
    segs.push({ kind: "common", h: commonCount, key: `c-${segs.length}` });
  }

  const total = segs.reduce((s, it) => s + it.h, 0) || 1;

  return (
    <div className="minimap">
      <div className="mm-label">Overview</div>
      <div className="mm-strip">
        {segs.map((seg) => {
          const heightPct = (seg.h / total) * 100;
          if (seg.kind === "common") {
            return (
              <div
                key={seg.key}
                className="mm-seg mm-common"
                style={{ height: `${heightPct}%` }}
              />
            );
          }
          const isActive = activeConflictIndex === seg.blockIndex;
          return (
            <button
              key={seg.key}
              type="button"
              className={`mm-seg mm-conflict ${isActive ? "is-active" : ""} ${
                seg.status === "resolved" ? "is-resolved" : ""
              } ${seg.status === "rejected" ? "is-rejected" : ""}`}
              style={{ height: `${heightPct}%` }}
              onClick={() => onJump(seg.blockIndex)}
              title={`Conflict ${seg.blockIndex + 1} — ${seg.status}`}
            >
              {seg.status === "resolved" && <span className="mm-check">✓</span>}
            </button>
          );
        })}
        <div
          className="mm-viewport"
          style={{
            top: `${scrollRatio * 100}%`,
            height: `${Math.max(viewportRatio * 100, 6)}%`,
          }}
        />
      </div>
    </div>
  );
}
