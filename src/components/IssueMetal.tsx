import { useCallback, useEffect, useRef } from "react";
import {
  createInstance, destroyInstance, isMetalFxSupported, PRESETS,
  setSharedPresetMode, updateInstance, useMetalBend, type MetalFxInstance,
} from "metal-fx";
import { liquidBendConfig, metalFlow } from "@/lib/metal";

const bend = liquidBendConfig();
const noBend = { ...bend, enabled: false };

export default function IssueMetal({ index }: { index: number }) {
  const metal = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<MediaQueryList | null>(null);
  // The bend hook tracks the whole document. Only deform the row under the pointer.
  const bendConfig = useCallback(() => (
    pointer.current?.matches && metal.current?.parentElement?.matches(":hover") ? bend : noBend
  ), []);
  useMetalBend(metal, bendConfig);

  useEffect(() => {
    const host = metal.current;
    const surface = canvas.current;
    if (!host || !surface) return;
    pointer.current = window.matchMedia(
      "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)",
    );
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference) and (forced-colors: none)");
    let visible = false;
    let sheet: MetalFxInstance | undefined;

    const sync = () => {
      const playing = visible && motion.matches;
      host.toggleAttribute("data-playing", playing);
      if (sheet) {
        updateInstance(sheet, { paused: !playing });
        return;
      }
      if (!playing || !isMetalFxSupported()) return;
      try {
        // Sample the full shared shader texture. CSS crops a different strip for each row.
        setSharedPresetMode({ ...PRESETS.chromatic.modes.dark, ...metalFlow });
        sheet = createInstance({
          hostCanvas: surface,
          cssWidth: 192,
          cssHeight: 96,
          kind: "pill",
          cornerRadius: 0,
          shaderScale: 1.2,
          mask: (ctx, width, height) => ctx.fillRect(0, 0, width, height),
          onFirstCopy: () => host.setAttribute("data-ready", ""),
        });
      } catch {
        // Keep the CSS reflection when the browser cannot initialize WebGL.
      }
    };
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    visibility.observe(host);
    motion.addEventListener("change", sync);
    return () => {
      motion.removeEventListener("change", sync);
      visibility.disconnect();
      if (sheet) destroyInstance(sheet);
    };
  }, []);

  // Negative delays start each highlight mid-pass, without staggering the rows.
  const duration = 5.2 + (index * 1.7) % 3.1;
  const phase = (0.3 + index * 1.236) % 2;
  return (
    <span ref={metal} className="issue-metal" aria-hidden="true">
      <span style={{ animationDuration: `${duration}s`, animationDelay: `${-duration * phase}s` }}>
        <canvas ref={canvas} style={{ top: `${-(index % 3) * 100}%` }} />
      </span>
    </span>
  );
}
