import { useEffect, useId, useRef, useState, type CSSProperties, type RefObject } from "react";
import { PlusIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useLanguage } from "@/lib/language";
import { scoreTone } from "@/lib/scores";

const holdMs = 1000;

// Each semicircle rotates inside a fixed half of the SVG. The cap follows the
// same angle, so the endpoint stays round without redrawing a stroke per frame.
function Sweep({ score, clip }: { score?: number; clip: string }) {
  const percent = score ?? 100;
  if (!percent) return null;
  return (
    <g
      className={score === undefined ? "test-sweep test-charge" : "test-sweep test-score"}
      style={{
        "--sweep-angle": `${percent * 3.6}deg`,
        "--right-part": Math.min(50, percent) / percent,
      } as CSSProperties}
    >
      <g clipPath={`url(#${clip}-right)`}>
        <path d="M32 58 A26 26 0 0 1 32 6" />
      </g>
      <g clipPath={`url(#${clip}-left)`}>
        <path d="M32 6 A26 26 0 0 1 32 58" />
      </g>
      <circle cx="32" cy="6" r="2.25" />
      <circle className="sweep-tip" cx="32" cy="6" r="2.25" />
    </g>
  );
}

function RingGraphic({ score, interactive }: { score: number | null; interactive?: boolean }) {
  const { t } = useLanguage();
  const clip = useId();
  return (
    <>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle className="score-ring-track" cx="32" cy="32" r="26" />
        {interactive ? (
          <>
            <defs>
              <clipPath id={`${clip}-right`}><rect x="32" width="32" height="64" /></clipPath>
              <clipPath id={`${clip}-left`}><rect width="32" height="64" /></clipPath>
            </defs>
            {score !== null && <Sweep clip={clip} score={score} />}
            <Sweep clip={clip} />
          </>
        ) : score !== null && (
          <circle
            className="score-ring-value" cx="32" cy="32" r="26"
            pathLength="100" strokeDasharray="100" strokeDashoffset={100 - score}
            transform="rotate(-90 32 32)"
          />
        )}
      </svg>
      {score === null ? (
        <span><PlusIcon aria-hidden="true" strokeWidth={1.75} />{t("test.new")}</span>
      ) : <span className="score-ring-number">{score}</span>}
    </>
  );
}

export function ScoreRing({ score, large }: { score: number; large?: boolean }) {
  const { t } = useLanguage();
  return (
    <div className={`score-ring is-${scoreTone(score)}${large ? " is-large" : ""}`} role="img" aria-label={t("score.outOf", score)}>
      <RingGraphic score={score} />
    </div>
  );
}

export default function TestRingButton({ score, large, label, trigger, open, onComplete }: {
  score: number | null;
  large?: boolean;
  label: string;
  trigger: RefObject<HTMLButtonElement | null>;
  open: boolean;
  onComplete: () => void;
}) {
  const { t } = useLanguage();
  const hold = useRef<{ pointerId: number; timer: number } | null>(null);
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);

  function cancel(pointerId?: number) {
    if (!hold.current || (pointerId !== undefined && pointerId !== hold.current.pointerId)) return;
    window.clearTimeout(hold.current.timer);
    hold.current = null;
    setHolding(false);
  }

  useEffect(() => {
    if (!holding) return;
    const interrupt = () => cancel();
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") cancel(); };
    window.addEventListener("blur", interrupt);
    window.addEventListener("keydown", escape);
    document.addEventListener("visibilitychange", interrupt);
    return () => {
      window.removeEventListener("blur", interrupt);
      window.removeEventListener("keydown", escape);
      document.removeEventListener("visibilitychange", interrupt);
      if (hold.current) window.clearTimeout(hold.current.timer);
    };
  }, [holding]);

  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(false), 1600);
    return () => window.clearTimeout(timer);
  }, [hint]);

  const tone = score === null ? "new-test-ring" : `is-${scoreTone(score)}`;
  const action = `${t("test.new")}: ${label}`;
  return (
    <Tooltip>
      <TooltipTrigger
        ref={trigger}
        type="button"
        className={`score-ring ${tone}${large ? " is-large" : ""}`}
        style={{ "--hold-duration": `${holdMs}ms` } as CSSProperties}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={score === null ? action : `${action} · ${t("score.outOf", score)}`}
        data-action={hint ? t("test.hold") : t("test.new")}
        data-holding={holding || undefined}
        data-hint={hint || undefined}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0 || hold.current || open) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setHint(false);
          setHolding(true);
          hold.current = {
            pointerId: event.pointerId,
            timer: window.setTimeout(() => {
              hold.current = null;
              setHolding(false);
              onComplete();
            }, holdMs),
          };
        }}
        onPointerMove={(event) => {
          if (!hold.current) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          const x = event.clientX - bounds.left - bounds.width / 2;
          const y = event.clientY - bounds.top - bounds.height / 2;
          if (Math.hypot(x, y) > bounds.width / 2) cancel(event.pointerId);
        }}
        onPointerUp={(event) => cancel(event.pointerId)}
        onPointerCancel={(event) => cancel(event.pointerId)}
        onLostPointerCapture={(event) => cancel(event.pointerId)}
        onContextMenu={(event) => { if (hold.current) event.preventDefault(); }}
        onClick={(event) => {
          if (open) return;
          // Keyboard and assistive technology activation require no timed gesture.
          if (event.detail === 0) {
            cancel();
            onComplete();
          } else {
            setHint(true);
          }
        }}
      >
        <RingGraphic score={score} interactive />
      </TooltipTrigger>
      <TooltipContent>{t("test.holdHelp")}</TooltipContent>
    </Tooltip>
  );
}
