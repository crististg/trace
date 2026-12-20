import { useState } from "react";
import { useRouter } from "next/router";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { useLanguage } from "@/lib/language";
import type { WorkspaceProps } from "@/server/pages";

export default function Connections({ github }: Pick<WorkspaceProps, "github">) {
  const { t } = useLanguage();
  const router = useRouter();
  const { query } = router;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(
    query.error === "account_already_linked_to_different_user"
      ? "connections.taken"
      : query.error ? "connections.failed" : "",
  );

  async function update(disconnect = false) {
    setPending(true);
    setError("");
    try {
      if (disconnect && github.accountId) {
        const result = await authClient.unlinkAccount({ accountId: github.accountId });
        if (!result.error) {
          await router.replace("/settings/connections");
          setPending(false);
          return;
        }
      } else {
        const result = await authClient.linkSocial({
          provider: "github",
          callbackURL: query.from === "import" ? "/dashboard/projects/new" : "/settings/connections",
          errorCallbackURL: "/settings/connections",
        });
        if (!result.error) return;
      }
    } catch {
      // Never render raw provider errors or callback parameters.
    }
    setError("connections.failed");
    setPending(false);
  }

  return (
    <section aria-label={t("connections.title")}>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b py-4">
        <div className="flex flex-col gap-1">
          <span className="font-semibold">GitHub</span>
          <p className="text-sm text-muted-foreground">
            {!github.enabled ? t("auth.unavailable", "GitHub") :
              github.accountId ? t("connections.connected") : t("connections.note")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {github.canDisconnect ? (
            <Button variant="ghost" disabled={pending} onClick={() => update(true)}>
              {t("connections.disconnect")}
            </Button>
          ) : null}
          <Button disabled={!github.enabled || pending} onClick={() => update()}>
            {t(github.accountId ? "connections.reconnect" : "connections.connect")}
          </Button>
        </div>
      </div>
      {error ? <p role="alert" className="mt-3 text-sm">{t(error)}</p> : null}
    </section>
  );
}
