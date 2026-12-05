import type {
  CortexAccountShape,
  SharedCortexState,
} from "../utils/sharedCortexLogic";
import { computeMemoryBudgetBreakdown } from "../utils/sharedCortexLogic";

interface MemoryBudgetBarProps {
  account: CortexAccountShape;
  cortexState: SharedCortexState;
  compact?: boolean;
}

const TOTAL_SEGMENTS = 24;

export function MemoryBudgetBar({
  account,
  cortexState,
  compact = false,
}: MemoryBudgetBarProps) {
  const breakdown = computeMemoryBudgetBreakdown(account, cortexState);
  const {
    localChars,
    dnaChars,
    capsuleChars,
    episodicChars,
    totalChars,
    maxSafeChars,
    serverCapChars,
  } = breakdown;

  // Compute discrete segment counts out of 24 (proportional to maxSafeChars = 5,700)
  const calcSegs = (chars: number) => {
    if (chars <= 0) return 0;
    return Math.max(1, Math.round((chars / maxSafeChars) * TOTAL_SEGMENTS));
  };

  let localSegs = calcSegs(localChars);
  let dnaSegs = calcSegs(dnaChars);
  let capSegs = calcSegs(capsuleChars);
  let epSegs = calcSegs(episodicChars);

  // Clamp total filled segments <= TOTAL_SEGMENTS
  while (localSegs + dnaSegs + capSegs + epSegs > TOTAL_SEGMENTS) {
    if (capSegs >= localSegs && capSegs >= dnaSegs && capSegs > 1) {
      capSegs -= 1;
    } else if (localSegs >= dnaSegs && localSegs > 1) {
      localSegs -= 1;
    } else if (dnaSegs > 1) {
      dnaSegs -= 1;
    } else if (epSegs > 1) {
      epSegs -= 1;
    } else {
      break;
    }
  }

  const segments: Array<"local" | "dna" | "capsule" | "episodic" | "empty"> = [];
  for (let i = 0; i < localSegs; i++) segments.push("local");
  for (let i = 0; i < dnaSegs; i++) segments.push("dna");
  for (let i = 0; i < capSegs; i++) segments.push("capsule");
  for (let i = 0; i < epSegs; i++) segments.push("episodic");
  while (segments.length < TOTAL_SEGMENTS) {
    segments.push("empty");
  }

  const segColorClass = (
    kind: "local" | "dna" | "capsule" | "episodic" | "empty"
  ) => {
    if (kind === "local") return "bg-indigo-400";
    if (kind === "dna") return "bg-cyan-400";
    if (kind === "capsule") return "bg-emerald-400";
    if (kind === "episodic") return "bg-amber-400";
    return "bg-zinc-800";
  };

  return (
    <div
      aria-label={`Anggaran memori efektif ${account.name}: ${totalChars} dari ${maxSafeChars} karakter`}
      className="space-y-1.5"
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-zinc-400 font-medium whitespace-nowrap truncate">
          Komposisi Memori Cortex
        </span>
        <span className="font-mono tabular-nums text-zinc-300 whitespace-nowrap shrink-0">
          {totalChars.toLocaleString("id-ID")} /{" "}
          {maxSafeChars.toLocaleString("id-ID")} chr
          {!compact && (
            <span className="hidden xl:inline text-zinc-500">
              {" "}
              (batas {serverCapChars.toLocaleString("id-ID")})
            </span>
          )}
        </span>
      </div>

      {/* 24-Segment Precision Meter (Zero Inline Styles) */}
      <div className="grid grid-cols-12 sm:grid-cols-24 gap-0.5 h-2">
        {segments.map((kind, idx) => (
          <div
            key={idx}
            className={`rounded-[2px] h-full ${segColorClass(kind)}`}
          />
        ))}
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-zinc-400">
          <span className="text-indigo-300">Lokal {localChars}</span>
          <span aria-hidden="true" className="text-zinc-600">
            ·
          </span>
          <span className="text-cyan-300">DNA {dnaChars}</span>
          <span aria-hidden="true" className="text-zinc-600">
            ·
          </span>
          <span className="text-emerald-300">Kapsul {capsuleChars}</span>
          <span aria-hidden="true" className="text-zinc-600">
            ·
          </span>
          <span className="text-amber-300">Episodik {episodicChars}</span>
        </div>
      )}
    </div>
  );
}
