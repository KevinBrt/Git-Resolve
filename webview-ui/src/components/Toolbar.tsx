type IconProps = { size?: number };

const Icon = ({
  size = 14,
  children,
}: {
  size?: number;
  children: React.ReactNode;
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.4}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);

const IconArrowUp = (p: IconProps) => (
  <Icon size={p.size}>
    <path d="M8 12.5V3.5" />
    <path d="M4 7.5L8 3.5L12 7.5" />
  </Icon>
);
const IconArrowDown = (p: IconProps) => (
  <Icon size={p.size}>
    <path d="M8 3.5V12.5" />
    <path d="M4 8.5L8 12.5L12 8.5" />
  </Icon>
);
const IconChevronLeft = (p: IconProps) => (
  <Icon size={p.size}>
    <path d="M10 3.5L5.5 8L10 12.5" />
  </Icon>
);
const IconChevronRight = (p: IconProps) => (
  <Icon size={p.size}>
    <path d="M6 3.5L10.5 8L6 12.5" />
  </Icon>
);
const IconChevronDown = (p: IconProps) => (
  <Icon size={p.size}>
    <path d="M3.5 6L8 10.5L12.5 6" />
  </Icon>
);
const IconSwap = (p: IconProps) => (
  <Icon size={p.size}>
    <path d="M2.5 5h10M10 2.5L12.5 5L10 7.5" />
    <path d="M13.5 11h-10M6 8.5L3.5 11L6 13.5" />
  </Icon>
);
const IconX = (p: IconProps) => (
  <Icon size={p.size}>
    <path d="M4 4L12 12" />
    <path d="M12 4L4 12" />
  </Icon>
);

interface ToolbarProps {
  totalConflicts: number;
  resolvedCount: number;
  onPrev: () => void;
  onNext: () => void;
  onAcceptAllLeft: () => void;
  onAcceptAllRight: () => void;
  onAcceptAllBoth: () => void;
  onRejectAll: () => void;
  highlightWords: boolean;
  onToggleHighlightWords: () => void;
}

export function Toolbar({
  totalConflicts,
  resolvedCount,
  onPrev,
  onNext,
  onAcceptAllLeft,
  onAcceptAllRight,
  onAcceptAllBoth,
  onRejectAll,
  highlightWords,
  onToggleHighlightWords,
}: ToolbarProps) {
  const unresolved = totalConflicts - resolvedCount;

  return (
    <div className="toolbar">
      <div className="tb-group tb-nav">
        <button
          className="tb-btn"
          onClick={onPrev}
          title="Previous conflict (Shift+F7)"
          disabled={totalConflicts === 0}
        >
          <IconArrowUp size={14} />
        </button>
        <button
          className="tb-btn"
          onClick={onNext}
          title="Next conflict (F7)"
          disabled={totalConflicts === 0}
        >
          <IconArrowDown size={14} />
        </button>
        <div className="tb-divider" />
        <button
          className="tb-btn tb-btn-wide"
          onClick={onAcceptAllLeft}
          title="Accept all Left (whole file)"
          disabled={totalConflicts === 0}
        >
          <IconChevronLeft size={14} />
          <span>Left</span>
        </button>
        <button
          className="tb-btn tb-btn-wide"
          onClick={onAcceptAllRight}
          title="Accept all Right (whole file)"
          disabled={totalConflicts === 0}
        >
          <span>Right</span>
          <IconChevronRight size={14} />
        </button>
        <button
          className="tb-btn"
          onClick={onAcceptAllBoth}
          title="Accept Both for all (whole file)"
          disabled={totalConflicts === 0}
        >
          <IconSwap size={14} />
        </button>
        <button
          className="tb-btn is-danger"
          onClick={onRejectAll}
          title="Reject all changes (whole file)"
          disabled={totalConflicts === 0}
        >
          <IconX size={14} />
        </button>
      </div>

      <div className="tb-group tb-mid">
        <button
          className={`tb-chip ${highlightWords ? "is-active" : ""}`}
          onClick={onToggleHighlightWords}
          title="Highlight differing words inside conflicting lines"
        >
          <span>Highlight {highlightWords ? "words" : "lines"}</span>
          <IconChevronDown size={11} />
        </button>
      </div>

      <div className="tb-group tb-counters">
        <span className="counter">
          <span className="counter-num">{totalConflicts}</span> conflict
          {totalConflicts === 1 ? "" : "s"}
        </span>
        <span className="counter-sep">·</span>
        <span className={`counter ${unresolved > 0 ? "is-warn" : "is-ok"}`}>
          <span className="counter-num">{unresolved}</span> remaining
        </span>
      </div>
    </div>
  );
}
