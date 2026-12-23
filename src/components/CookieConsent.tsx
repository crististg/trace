import { CookieIcon } from "lucide-react";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { michroma } from "@/fonts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { readCookieChoice, saveCookieChoice, subscribeCookieChoice } from "@/lib/cookie-consent";

export function CookiePreferencesTrigger() {
  return <DialogTrigger>Cookie preferences</DialogTrigger>;
}

export default function CookieConsent({ children }: { children: ReactNode }) {
  // Wait for the browser's answer so returning visitors never see a flash of the card.
  const choice = useSyncExternalStore(subscribeCookieChoice, readCookieChoice, () => undefined);
  const [open, setOpen] = useState(false);
  const [rememberPreferences, setRememberPreferences] = useState(false);

  function save(allowPreferences: boolean) {
    saveCookieChoice(allowPreferences ? "accepted" : "rejected");
    setOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setRememberPreferences(choice === "accepted");
        setOpen(next);
      }}
    >
      {children}
      {choice === null && (
        <aside className="cookie-consent" aria-labelledby="cookie-title">
          <h2 id="cookie-title" className="flex items-center gap-2 font-heading text-base">
            <CookieIcon className="size-5" strokeWidth={1.6} aria-hidden="true" />
            Cookies
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            TRACE uses cookies to keep you signed in. With your permission, we’ll also remember your last sign-in method and sidebar layout.
          </p>
          <div className="mt-4 flex gap-2">
            <Button className="h-10 flex-1" onClick={() => save(true)}>Accept</Button>
            <DialogTrigger render={<Button variant="outline" className="h-10 flex-1" />}>
              Preferences
            </DialogTrigger>
          </div>
        </aside>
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
              Remember sign-in method and sidebar layout
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2"
                aria-describedby="cookie-preferences-detail"
                checked={rememberPreferences}
                onChange={(event) => setRememberPreferences(event.target.checked)}
              />
            </label>
            <p id="cookie-preferences-detail" className="mt-1.5 leading-relaxed text-muted-foreground">
              This browser remembers which sign-in button you last used for 30 days and whether your sidebar is open for seven days. Turning this off removes both cookies.
            </p>
          </div>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Your cookie choice and any theme, text size or language you select stay in this browser’s local storage until you change them or clear site data.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" className="h-10" onClick={() => save(false)}>Reject optional</Button>
          <Button className="h-10" onClick={() => save(rememberPreferences)}>Save preferences</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
