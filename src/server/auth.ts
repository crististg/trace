import { betterAuth } from "better-auth";
import { getOAuthState } from "better-auth/api";
import { lastLoginMethod } from "better-auth/plugins";
import { Pool } from "pg";
import { loginMethodCookie } from "../lib/cookie-consent";

const day = 24 * 60 * 60;
const shared = globalThis as typeof globalThis & { tracePool?: Pool };

export function database() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Set DATABASE_URL before starting TRACE.");
  return shared.tracePool ??= new Pool({ connectionString, connectionTimeoutMillis: 5000 });
}

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET } = process.env;

export const providers = {
  google: Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET),
  github: Boolean(GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET),
};

function createAuth() {
  const secret = process.env.BETTER_AUTH_SECRET;
  const baseURL = process.env.BETTER_AUTH_URL;
  if (!secret || secret.length < 32 || !baseURL) {
    throw new Error("Configure BETTER_AUTH_URL and a random BETTER_AUTH_SECRET (32+ characters).");
  }
  // OAuth uses the same callback for new and returning users, regardless of
  // which page started the flow. Only the server knows if it created a user.
  const registrations = new WeakSet<Request>();
  return betterAuth({
    appName: "TRACE",
    telemetry: { enabled: false },
    baseURL,
    secret,
    database: database(),
    emailAndPassword: { enabled: true },
    plugins: [
      lastLoginMethod({
        cookieName: loginMethodCookie,
        maxAge: 30 * day,
        async beforeStoreCookie(ctx, method) {
          return method === "email"
            ? ctx.request?.headers.get("x-trace-remember-method") === "1"
            : (await getOAuthState())?.rememberMethod === true;
        },
      }),
    ],
    session: { expiresIn: day, disableSessionRefresh: true },
    databaseHooks: {
      user: {
        create: {
          async before(_user, ctx) {
            if (ctx?.request) registrations.add(ctx.request);
          },
        },
      },
      session: {
        create: {
          async before(session, ctx) {
            if (!ctx?.request || registrations.has(ctx.request)) return;
            const remember = ctx.path === "/sign-in/email"
              ? ctx.request.headers.get("x-trace-remember") === "1"
              : (await getOAuthState())?.remember === true;
            if (!remember) return;

            const expiresIn = 10 * day;
            // The cookie uses the endpoint's config, not the database expiry.
            // Replace the request-local copy; never mutate the shared config.
            ctx.context.sessionConfig = { ...ctx.context.sessionConfig, expiresIn };
            return { data: { ...session, expiresAt: new Date(session.createdAt.getTime() + expiresIn * 1000) } };
          },
        },
      },
    },
    socialProviders: {
      ...(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && {
        google: { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET },
      }),
      ...(GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET && {
        github: { clientId: GITHUB_CLIENT_ID, clientSecret: GITHUB_CLIENT_SECRET },
      }),
    },
    account: {
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        // A matching email is not consent to merge accounts. The owner must
        // sign in first and complete a separate provider authorization.
        disableImplicitLinking: true,
        allowDifferentEmails: true,
        allowUnlinkingAll: false,
      },
    },
    disabledPaths: ["/get-access-token", "/refresh-token", "/account-info"],
    onAPIError: { errorURL: `${new URL(baseURL).origin}/sign-in` },
  });
}

let instance: ReturnType<typeof createAuth> | undefined;
export function auth() {
  return instance ??= createAuth();
}
