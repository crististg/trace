import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/router";
import { CheckIcon, CopyIcon } from "lucide-react";
import { queueProjectDeletedToast } from "@/components/ProjectDeletedToast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/lib/language";

export default function RemoveProject({ id, label, repo, open, onClose, trigger }: {
  id: string;
  label: string;
  repo?: string;
  open: boolean;
  onClose: () => void;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useLanguage();
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const canRemove = name !== "" && name === label && !pending;

  useEffect(() => {
    if (copyStatus !== "copied") return;
    const timer = window.setTimeout(() => setCopyStatus("idle"), 1500);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  async function copyName() {
    try {
      await navigator.clipboard.writeText(label);
      setCopyStatus("copied");
      inputRef.current?.focus();
    } catch {
      setCopyStatus("failed");
    }
  }

  async function remove() {
    if (!canRemove) return;
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (response.status === 401) {
        window.location.replace("/sign-in");
        return;
      }
      if (response.status === 204) {
        queueProjectDeletedToast(id, response.headers.get("X-Undo-Until"));
        const fromCard = router.pathname === "/dashboard" || router.pathname === "/dashboard/projects";
        await router.replace(fromCard ? router.asPath : "/dashboard/projects", undefined, { scroll: !fromCard });
        return;
      }
    } catch {
      // Keep the confirmation open if the request failed.
    }
    setFailed(true);
    setPending(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => { if (!pending && !next) onClose(); }}
      onOpenChangeComplete={(next) => {
        if (!next) {
          setName("");
          setFailed(false);
          setCopyStatus("idle");
        }
      }}
    >
      <DialogContent
        finalFocus={trigger}
        initialFocus={inputRef}
        showCloseButton={false}
        className="top-1/2 max-h-[90dvh] max-w-md -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[var(--radius-surface)] p-5 motion-reduce:transition-none"
      >
        <DialogTitle className="wrap-anywhere">{t("project.removeTitle", label)}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {t(repo ? "project.removeNote" : "project.removeExampleNote")}
          {repo && <span className="mt-2 block font-medium">{repo}</span>}
        </DialogDescription>
        <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void remove(); }}>
          <div className="flex flex-col gap-2 text-sm">
            <div>
              <label htmlFor={inputId}>{t("project.confirmName")}</label>{" "}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="size-auto max-w-full gap-1 align-middle text-left whitespace-normal"
                aria-label={`${t("project.copyName")}: ${label}`}
                disabled={pending}
                onClick={(event) => {
                  const selection = window.getSelection();
                  // Preserve a selection on the name without blocking the adjacent icon.
                  if (event.detail > 0 && event.target instanceof Node &&
                      selection && !selection.isCollapsed && selection.containsNode(event.target, true)) {
                    return;
                  }
                  void copyName();
                }}
              >
                <strong id={`${inputId}-name`} className="wrap-anywhere font-bold select-text">{label}</strong>
                <span className="grid size-6 shrink-0 place-items-center text-muted-foreground">
                  {copyStatus === "copied" ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
                </span>
              </Button>
              <span role="status" className={copyStatus === "failed" ? "block text-xs" : "sr-only"}>
                {copyStatus === "copied" && t("project.nameCopied")}
                {copyStatus === "failed" && t("project.copyError")}
              </span>
            </div>
            <Input
              id={inputId}
              aria-describedby={`${inputId}-name`}
              ref={inputRef}
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={pending}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="h-10"
            />
          </div>
          {failed && <p role="alert" className="text-sm">{t("project.removeError")}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
              {t("project.cancel")}
            </DialogClose>
            <Button type="submit" disabled={!canRemove} className="bg-destructive text-background hover:bg-destructive/90">
              {t(pending ? "project.removing" : "project.remove")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
