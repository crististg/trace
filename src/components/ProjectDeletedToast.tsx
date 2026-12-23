import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language";

const storageKey = "trace:project-deleted";
type Deletion = { id: string; undoUntil: string | null };
let fallback: Deletion | null = null;

export function queueProjectDeletedToast(id: string, undoUntil: string | null) {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ id, undoUntil }));
  } catch {
    fallback = { id, undoUntil };
  }
}

export default function ProjectDeletedToast() {
  const { t } = useLanguage();
  const router = useRouter();
  const [deletion, setDeletion] = useState<Deletion | null>(null);
  const [status, setStatus] = useState<"idle" | "pending" | "failed">("idle");

  useEffect(() => {
    // Mount the live region before announcing the one-time message.
    const frame = requestAnimationFrame(() => {
      let item = fallback;
      fallback = null;
      try {
        const stored = sessionStorage.getItem(storageKey);
        sessionStorage.removeItem(storageKey);
        if (stored && !item) item = JSON.parse(stored);
      } catch {
        // Client-side navigation can still use the in-memory fallback.
      }
      if (typeof item?.id === "string" && (!item.undoUntil || Date.parse(item.undoUntil) > Date.now())) {
        setDeletion(item);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  async function undo() {
    if (!deletion?.undoUntil || status === "pending") return;
    setStatus("pending");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(deletion.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ undoUntil: deletion.undoUntil }),
      });
      if (response.status === 401) {
        await router.replace("/sign-in");
        return;
      }
      if (response.ok) {
        await router.replace(router.asPath, undefined, { scroll: false });
        setDeletion(null);
        return;
      }
    } catch {
      // Show the error in the same notification.
    }
    setStatus("failed");
  }

  return (
    <div role="status">
      {deletion && (
        <div
          className="project-deleted-toast"
          data-status={status}
          aria-busy={status === "pending"}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) setDeletion(null);
          }}
        >
          {status === "failed" ? (
            <>
              <CircleAlertIcon size={18} aria-hidden="true" />
              <span>{t("project.undoError")}</span>
            </>
          ) : (
            <>
              <CircleCheckIcon size={18} aria-hidden="true" />
              <span>{t("project.deleted")}</span>
              {deletion.undoUntil && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="ml-auto h-auto min-h-7 max-w-1/2 py-1 whitespace-normal pointer-coarse:min-h-10"
                  onClick={undo}
                  disabled={status === "pending"}
                >
                  {t(status === "pending" ? "project.restoring" : "project.undo")}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
