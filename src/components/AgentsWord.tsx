import { useEffect, useRef, useState } from "react";
import { MetalText, PRESETS, setCursorLightConfig, setSharedPresetMode, useMetalBend } from "metal-fx";
import { liquidBendConfig, metalFlow } from "@/lib/metal";

// The shader only moves while one shared WebGL clock keeps drawing.
// Two things stop that clock in WebKit: transferToImageBitmap on an
// OffscreenCanvas drops the context after the first frame, and the
// library's support probe calls loseContext(), which tears down the
// real context too. Hide OffscreenCanvas until the engine picks the
// onscreen canvas, and ignore that probe's loseContext.
const savedOffscreen =
  typeof window === "undefined" ? undefined : window.OffscreenCanvas;
if (typeof window !== "undefined") {
  delete (window as Partial<Window & typeof globalThis>).OffscreenCanvas;
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (
    this: HTMLCanvasElement,
    type: string,
    attrs?: unknown,
  ) {
    const gl = orig.call(this, type as "2d", attrs as CanvasRenderingContext2DSettings);
    if (gl && String(type).includes("webgl")) {
      const ctx = gl as WebGL2RenderingContext;
      const getExtension = ctx.getExtension.bind(ctx);
      ctx.getExtension = ((name: string) => {
        const extension = getExtension(name) as { loseContext?: () => void; restoreContext?: () => void } | null;
        if (extension && name === "WEBGL_lose_context") {
          return { loseContext() {}, restoreContext() { extension.restoreContext?.(); } };
        }
        return extension;
      }) as WebGL2RenderingContext["getExtension"];
    }
    return gl;
  } as typeof orig;
}

type ThemeName = "light" | "dark";

function tuneMetal(theme: ThemeName) {
  const mode = PRESETS.chromatic.modes[theme];
  setSharedPresetMode({ ...mode, ...metalFlow });
}

function themeName(): ThemeName {
  const root = document.documentElement;
  if (root.dataset.theme === "light") return "light";
  if (root.dataset.theme === "dark" || root.classList.contains("dark")) return "dark";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function LiquidWord({ theme }: { theme: ThemeName }) {
  const ref = useRef<HTMLElement>(null);
  useMetalBend(ref, liquidBendConfig);

  useEffect(() => {
    if (savedOffscreen) window.OffscreenCanvas = savedOffscreen;
  }, []);

  return (
    <span ref={ref} className="agents-metal">
      <MetalText
        font="700 1em/1.15 var(--font-michroma), sans-serif"
        color={theme === "dark" ? "#000000" : "#fbfbfb"}
        theme={theme}
        strength={0.9}
        metalOpacity={0.92}
        shaderScale={1.2}
        innerShadow={null}
      >
        agents
      </MetalText>
    </span>
  );
}

export default function AgentsWord() {
  const [theme, setTheme] = useState<ThemeName | null>(null);

  useEffect(() => {
    setCursorLightConfig({ cursor: false });
    const sync = () => {
      const next = themeName();
      setTheme(next);
      tuneMetal(next);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  if (!theme) return <span>agents</span>;

  return <LiquidWord theme={theme} />;
}
