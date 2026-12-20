import { useEffect, useRef } from "react";

type Hub = {
  range: number[];
  mount: (
    host: { stage: HTMLElement; svg: SVGSVGElement; read: { textContent: string } },
    value: number,
  ) => { destroy: () => void };
};

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const found = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (found?.dataset.loaded === "true") {
      resolve();
      return;
    }
    const script = found ?? document.createElement("script");
    const done = () => {
      script.dataset.loaded = "true";
      resolve();
    };
    script.addEventListener("load", done, { once: true });
    script.addEventListener("error", () => reject(new Error(src)), { once: true });
    if (!found) {
      script.src = src;
      document.body.appendChild(script);
    }
  });
}

export default function HeroDrawing() {
  const stage = useRef<HTMLDivElement>(null);
  const caption = useRef<HTMLElement>(null);

  useEffect(() => {
    const host = stage.current;
    const label = caption.current;
    if (!host || !label) return;
    let destroy = () => {};
    let alive = true;

    const read = {
      get textContent() {
        return label.textContent ?? "";
      },
      set textContent(value: string) {
        label.textContent = !value || value === "rest" ? "" : value;
      },
    };

    const win = window as Window & {
      HL?: { inject: (root: Document) => void; mk: (tag: string, attrs: Record<string, string>, parent: HTMLElement) => SVGSVGElement };
      TRACE_HUB?: Hub;
      hairline?: (figure: Hub) => void;
    };
    win.hairline = (figure) => {
      win.TRACE_HUB = figure;
    };

    loadScript("/hairline-kernel.js")
      .then(() => loadScript("/hub.js"))
      .then(() => {
        if (!alive || !host.isConnected || !win.HL || !win.TRACE_HUB) return;
        win.HL.inject(document);
        host.replaceChildren();
        const svg = win.HL.mk("svg", { viewBox: "0 0 400 320", "aria-hidden": "true" }, host);
        const handle = win.TRACE_HUB.mount({ stage: host, svg, read }, win.TRACE_HUB.range[1]);
        destroy = () => handle.destroy();
      })
      .catch(() => {});

    return () => {
      alive = false;
      destroy();
    };
  }, []);

  return (
    <figure className="hero-figure">
      <div
        ref={stage}
        data-hairline="hub"
        role="img"
        aria-label="Three agents leave the mark. The node under the pointer lights the way back."
      />
      <figcaption ref={caption} />
    </figure>
  );
}
