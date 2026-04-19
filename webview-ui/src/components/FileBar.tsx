const IconFile = ({ size = 14 }: { size?: number }) => (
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
    <path d="M9 1.5H3.5v13H12.5V5L9 1.5z" />
    <path d="M9 1.5V5h3.5" />
  </svg>
);

const IconGit = ({ size = 11 }: { size?: number }) => (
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
    <circle cx="4.5" cy="3.5" r="1.3" />
    <circle cx="4.5" cy="12.5" r="1.3" />
    <circle cx="11.5" cy="8" r="1.3" />
    <path d="M4.5 4.8v6.4M4.5 8h5.7" />
  </svg>
);

interface FileBarProps {
  fileName?: string;
  oursLabel: string;
  theirsLabel: string;
}

export function FileBar({ fileName, oursLabel, theirsLabel }: FileBarProps) {
  return (
    <div className="filebar">
      <div className="filebar-left">
        <IconFile size={14} />
        <span className="filebar-path">
          <span className="path-name">{fileName ?? "merge"}</span>
        </span>
      </div>
      <div className="filebar-center">
        <div className="branch-pill branch-left">
          <IconGit size={11} />
          <span>{oursLabel}</span>
        </div>
        <span className="arrow-merge">→</span>
        <div className="branch-pill branch-right">
          <IconGit size={11} />
          <span>{theirsLabel}</span>
        </div>
      </div>
      <div className="filebar-right">
        <span className="hint">
          <kbd>F7</kbd> next · <kbd>⌥←</kbd> left · <kbd>⌥→</kbd> right
        </span>
      </div>
    </div>
  );
}
