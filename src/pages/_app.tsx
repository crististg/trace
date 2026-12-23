import "@/styles/globals.css";
import "@/styles/docs.css";
import type { AppProps } from "next/app";
import { useLayoutEffect } from "react";
import { useRouter } from "next/router";
import { michroma, montserrat } from "@/fonts";
import CookieConsent from "@/components/CookieConsent";
import Header from "@/components/Header";
import MarketingFooter from "@/components/MarketingFooter";
import { LanguageProvider } from "@/lib/language";

function useMatteGrid() {
  useLayoutEffect(() => {
    const sync = () => {
      const sx = window.scrollX;
      const sy = window.scrollY;
      document.querySelectorAll<HTMLElement>(".matte").forEach((el) => {
        const rect = el.getBoundingClientRect();
        el.style.setProperty("--matte-x", `${-(rect.left + sx)}px`);
        el.style.setProperty("--matte-y", `${-(rect.top + sy)}px`);
      });
    };

    sync();
    window.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    const resizeObserver = new ResizeObserver(sync);
    resizeObserver.observe(document.documentElement);
    const mutationObserver = new MutationObserver(sync);
    mutationObserver.observe(document.body, { childList: true, subtree: true });

    return () => {
      window.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, []);
}

export default function App({ Component, pageProps }: AppProps) {
  const router = useRouter();
  const hideSiteChrome =
    router.pathname.startsWith("/docs/") ||
    router.pathname === "/sign-in" ||
    router.pathname === "/sign-up" ||
    router.pathname === "/dashboard" ||
    router.pathname.startsWith("/dashboard/") ||
    router.pathname === "/settings" ||
    router.pathname.startsWith("/settings/");
  const hideGrid = hideSiteChrome || router.pathname === "/pricing";
  const isMarketing = router.pathname === "/" || router.pathname === "/pricing";
  const isApp =
    router.pathname === "/dashboard" ||
    router.pathname.startsWith("/dashboard/") ||
    router.pathname === "/settings" ||
    router.pathname.startsWith("/settings/");
  useMatteGrid();

  return (
    <LanguageProvider>
      <div className={`${michroma.variable} ${montserrat.variable} ${montserrat.className} relative z-0 flex ${isApp ? "min-h-dvh" : "min-h-screen"} flex-col overflow-x-clip`}>
        {hideGrid ? null : <div aria-hidden="true" className="grid-layer" />}
        {hideSiteChrome ? null : <Header />}
        <Component {...pageProps} />
        {isMarketing && (
          <CookieConsent>
            <MarketingFooter />
          </CookieConsent>
        )}
      </div>
    </LanguageProvider>
  );
}
