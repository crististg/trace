import { CookieIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { michroma } from "@/fonts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { readCookieChoice, saveCookieChoice, subscribeCookieChoice } from "@/lib/cookie-consent";

export default function CookieConsent() {
  // Wait for the browser's answer so returning visitors never see a flash of the card.
  const choice = useSyncExternalStore(subscribeCookieChoice, readCookieChoice, () => undefined);
  const [open, setOpen] = useState(false);
  const [rememberLayout, setRememberLayout] = useState(false);

  function save(allowLayout: boolean) {
    saveCookieChoice(allowLayout ? "accepted" : "rejected");
    setOpen(false);
  }

  if (choice === undefined) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setRememberLayout(choice === "accepted");
        setOpen(next);
      }}
    >
      {choice === null ? (
        <aside className="cookie-consent" aria-labelledby="cookie-title">
          <h2 id="cookie-title" className="flex items-center gap-2 font-heading text-base">
            <CookieIcon className="size-5" strokeWidth={1.6} aria-hidden="true" />
            Cookies
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            TRACE uses cookies to keep you signed in. With your permission, we’ll also remember your sidebar layout.
          </p>
          <div className="mt-4 flex gap-2">
            <Button className="h-10 flex-1" onClick={() => save(true)}>Accept</Button>
            <DialogTrigger render={<Button variant="outline" className="h-10 flex-1" />}>
              Preferences
            </DialogTrigger>
          </div>
        </aside>
      ) : (
        <footer className="mx-auto mt-auto w-[min(72rem,calc(100%-3rem))] pb-[max(1rem,env(safe-area-inset-bottom))] text-right">
          <DialogTrigger className="min-h-11 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-2">
            Cookie preferences
          </DialogTrigger>
        </footer>
      )}
      <DialogContent
        className={`${michroma.variable} cookie-preferences top-1/2 max-h-[90dvh] max-w-lg -translate-y-1/2 gap-0 overflow-y-auto overscroll-contain rounded-[var(--radius-surface)] p-5`}
      >
        <DialogTitle className="pr-8">Cookie preferences</DialogTitle>
        <DialogDescription className="mt-2 leading-relaxed">
          Cookies are small pieces of data your browser sends back to TRACE. We don’t use advertising or analytics cookies.
        </DialogDescription>
        <div className="my-4 divide-y border-y text-sm">
          <div className="py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">Sign-in and security</span>
              <span className="text-xs text-muted-foreground">Always on</span>
            </div>
            <p className="mt-1.5 leading-relaxed text-muted-foreground">
              These cookies verify your sign-in. Your session lasts up to one day, or up to 10 days if you choose to stay signed in.
            </p>
          </div>
          <div className="py-4">
            <label className="flex cursor-pointer items-center justify-between gap-3 font-semibold">
              Remember sidebar layout
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2"
                aria-describedby="cookie-sidebar"
                checked={rememberLayout}
                onChange={(event) => setRememberLayout(event.target.checked)}
              />
            </label>
            <p id="cookie-sidebar" className="mt-1.5 leading-relaxed text-muted-foreground">
              A cookie remembers whether your dashboard sidebar is open or closed for seven days. Turning this off removes the cookie.
            </p>
          </div>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Your cookie choice and any theme, text size or language you select stay in this browser’s local storage until you change them or clear site data.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" className="h-10" onClick={() => save(false)}>Reject optional</Button>
          <Button className="h-10" onClick={() => save(rememberLayout)}>Save preferences</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
