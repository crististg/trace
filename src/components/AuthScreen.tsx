import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { authClient } from "@/lib/auth-client";
import { readCookieChoice } from "@/lib/cookie-consent";
import { useLanguage } from "@/lib/language";
import type { SignInProps } from "@/server/pages";

type AuthMode = "sign-in" | "sign-up";

const copy: Record<
  AuthMode,
  {
    title: string;
    subtitle: string;
    submit: string;
    switchHref: string;
    switchLead: string;
    switchLabel: string;
  }
> = {
  "sign-in": {
    title: "Welcome back",
    subtitle: "Sign in to trace with Google, GitHub, or your email.",
    submit: "Sign in",
    switchHref: "/sign-up",
    switchLead: "Don't have an account?",
    switchLabel: "Sign up",
  },
  "sign-up": {
    title: "Create your account",
    subtitle: "Sign up for trace with Google, GitHub, or your email.",
    submit: "Sign up",
    switchHref: "/sign-in",
    switchLead: "Already have an account?",
    switchLabel: "Sign in",
  },
};

function BackArrow() {
  return (
    <Link href="/" className="auth-back" aria-label="Back">
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <path
          d="M11.5 4.5 6 10l5.5 5.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </Link>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
      <path
        fill="currentColor"
        d="M17.6 9.2c0-.6-.1-1.2-.2-1.8H9v3.4h4.8a4.1 4.1 0 0 1-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.5Z"
      />
      <path
        fill="currentColor"
        d="M9 18c2.4 0 4.5-.8 6-2.2l-2.9-2.2c-.8.6-1.9.9-3.1.9-2.4 0-4.4-1.6-5.1-3.8H.9v2.3A9 9 0 0 0 9 18Z"
      />
      <path
        fill="currentColor"
        d="M3.9 10.7a5.4 5.4 0 0 1 0-3.4V5H.9a9 9 0 0 0 0 8l3-2.3Z"
      />
      <path
        fill="currentColor"
        d="M9 3.6c1.3 0 2.5.5 3.4 1.3l2.6-2.6A9 9 0 0 0 .9 5l3 2.3C4.6 5.2 6.6 3.6 9 3.6Z"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path
        fill="currentColor"
        d="M8 0C3.6 0 0 3.6 0 8c0 3.5 2.3 6.5 5.5 7.6.4.1.7-.2.7-.4v-1.5c-2.2.5-2.7-1-2.7-1-.4-.9-.9-1.2-.9-1.2-.7-.5.1-.5.1-.5.8.1 1.2.8 1.2.8.7 1.2 1.9.9 2.3.7.1-.5.3-.9.5-1.1-1.8-.2-3.6-.9-3.6-4 0-.9.3-1.6.8-2.2-.1-.2-.4-1 .1-2.1 0 0 .7-.2 2.2.8a7.5 7.5 0 0 1 4 0c1.5-1 2.2-.8 2.2-.8.4 1.1.2 1.9.1 2.1.5.6.8 1.3.8 2.2 0 3.1-1.9 3.7-3.6 4 .3.2.6.7.6 1.4v2.1c0 .2.3.5.7.4A8 8 0 0 0 16 8c0-4.4-3.6-8-8-8Z"
      />
    </svg>
  );
}

export default function AuthScreen({ mode, providers, lastMethod }: SignInProps & { mode: AuthMode }) {
  const text = copy[mode];
  const { t } = useLanguage();
  const lastUsed = mode === "sign-in" && <span className="auth-last-used">{t("auth.lastUsed")}</span>;
  const router = useRouter();
  const { query } = router;
  const [remember, setRemember] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(
    query.error === "account_not_linked" ? "auth.notLinked" : query.error ? "auth.failed" : "",
  );

  async function social(provider: keyof SignInProps["providers"]) {
    setError("");
    setPending(true);
    try {
      const result = await authClient.signIn.social({
        provider,
        additionalData: { remember, rememberMethod: readCookieChoice() === "accepted" },
        callbackURL: "/dashboard",
        errorCallbackURL: `/${mode}`,
      });
      if (!result.error) return;
    } catch {
      // Provider and network errors use the same retry affordance.
    }
    setPending(false);
    setError("auth.failed");
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const credentials = {
      email: String(data.get("email")).trim(),
      password: String(data.get("password")),
    };
    setPending(true);
    setError("");
    try {
      const headers = { "x-trace-remember-method": readCookieChoice() === "accepted" ? "1" : "0" };
      const result = mode === "sign-up"
        ? await authClient.signUp.email({ ...credentials, name: String(data.get("name")).trim() }, { headers })
        : await authClient.signIn.email(credentials, {
            // Both choices persist across browser restarts. Better Auth's
            // rememberMe: false would instead drop the cookie on close.
            headers: { ...headers, "x-trace-remember": remember ? "1" : "0" },
          });
      if (!result.error) {
        await router.replace("/dashboard");
        return;
      }
      setError(mode === "sign-up" ? "auth.signupFailed" : "auth.invalid");
    } catch {
      setError("auth.failed");
    }
    setPending(false);
  }

  return (
    <div className="auth-screen">
      <section className="auth-form-side">
        <BackArrow />
        <div className="auth-form-wrap">
          <h1>{text.title}</h1>
          <p className="auth-subtitle">{text.subtitle}</p>
          <div className="auth-providers">
            <button type="button" disabled={pending || !providers.google} onClick={() => social("google")}>
              <GoogleIcon />
              Continue with Google
              {providers.google && lastMethod === "google" && lastUsed}
            </button>
            <button type="button" disabled={pending || !providers.github} onClick={() => social("github")}>
              <GitHubIcon />
              Continue with GitHub
              {providers.github && lastMethod === "github" && lastUsed}
            </button>
          </div>
          {!providers.github || !providers.google ? (
            <p className="mt-3 text-sm text-muted-foreground">
              {t("auth.unavailable", [!providers.google && "Google", !providers.github && "GitHub"].filter(Boolean).join(" / "))}
            </p>
          ) : null}
          <div className="auth-divider">or</div>
          <form onSubmit={onSubmit}>
            {mode === "sign-up" ? (
              <label>
                Name
                <input type="text" name="name" autoComplete="name" required pattern=".*\S.*" />
              </label>
            ) : null}
            <label>
              Email
              <input type="email" name="email" autoComplete="email" required />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                minLength={mode === "sign-up" ? 8 : undefined}
                maxLength={128}
                autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                required
              />
            </label>
            {error ? <p role="alert" className="text-sm">{t(error)}</p> : null}
            {mode === "sign-in" && (
              <label className="auth-remember">
                <input
                  type="checkbox"
                  checked={remember}
                  disabled={pending}
                  onChange={(event) => setRemember(event.target.checked)}
                />
                {t("auth.remember")}
              </label>
            )}
            <button type="submit" className="auth-submit" disabled={pending}>
              {text.submit}
              {lastMethod === "email" && lastUsed}
            </button>
          </form>
          <p className="auth-switch">
            {text.switchLead} <a href={text.switchHref}>{text.switchLabel}</a>
          </p>
        </div>
      </section>
      <aside className="auth-plain">
        <p>
          Is your app ready for agents?
        </p>
      </aside>
    </div>
  );
}
