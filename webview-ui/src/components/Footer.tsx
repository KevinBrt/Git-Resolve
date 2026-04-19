interface FooterProps {
  unresolvedCount: number;
  allDone: boolean;
  onReset: () => void;
  onCancel: () => void;
  onApply: () => void;
}

export function Footer({
  unresolvedCount,
  allDone,
  onReset,
  onCancel,
  onApply,
}: FooterProps) {
  return (
    <div className="footer">
      <div className="footer-left">
        <div className={`footer-status ${allDone ? "is-ok" : ""}`}>
          <span className="dot" />
          {allDone ? (
            <span>All conflicts resolved · ready to apply</span>
          ) : (
            <span>
              {unresolvedCount} conflict{unresolvedCount === 1 ? "" : "s"}{" "}
              remaining
            </span>
          )}
        </div>
      </div>
      <div className="footer-right">
        <button className="btn btn-ghost" onClick={onReset}>
          Reset
        </button>
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!allDone} onClick={onApply}>
          Apply merge
        </button>
      </div>
    </div>
  );
}
