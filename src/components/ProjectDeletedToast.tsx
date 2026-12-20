import { useEffect, useState } from "react";
import { CircleCheckIcon } from "lucide-react";
import { useLanguage } from "@/lib/language";

const storageKey = "trace:project-deleted";

export function queueProjectDeletedToast() {
  try {
    sessionStorage.setItem(storageKey, "1");
  } catch {
    // Blocked storage must not interrupt the redirect after deletion.
  }
}

export default function ProjectDeletedToast() {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Mount the live region before announcing the one-time message.
    const frame = requestAnimationFrame(() => {
      try {
        if (!sessionStorage.getItem(storageKey)) return;
        sessionStorage.removeItem(storageKey);
      } catch {
        return;
      }
      setVisible(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div role="status">
      {visible && (
        <div className="project-deleted-toast" onAnimationEnd={() => setVisible(false)}>
          <CircleCheckIcon size={18} aria-hidden="true" />
          {t("project.deleted")}
        </div>
      )}
    </div>
  );
}
