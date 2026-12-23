import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { bearer, jwt } from "better-auth/plugins";
import { env } from "./config/env.js";
import { getDbHandle, getMongoClient } from "./db/mongo.js";

/**
 * Better Auth configuration.
 *
 * - MongoDB adapter; user records are stored in the domain `users`
 *   collection (modelName "users", Better Auth `image` mapped to the domain
 *   field `profileImage`), so there is a single source of truth for accounts.
 * - `role` and `status` are additional fields with `input: false`: clients
 *   can never set them through registration or profile updates. Every new
 *   account (email/password, Google or GitHub) starts as an active buyer.
 * - No email verification and no forgot-password flow, per assignment rules.
 * - bearer() lets API clients send the session token as
 *   `Authorization: Bearer <token>`; jwt() exposes /api/auth/token and a
 *   JWKS endpoint for JWT-based verification (Challenge 4).
 */
/**
 * In production the client and API live on different sites (separate
 * vercel.app subdomains), so the browser treats client -> API fetches as
 * cross-site and would withhold a SameSite=Lax session cookie, bouncing
 * logged-in users to login on dashboard reload. SameSite=None (with Secure
 * and HttpOnly) lets the cookie travel on those credentialed fetches.
 * Local development and same-origin deployments keep the Lax default.
 */
function isCrossSiteProduction(): boolean {
  if (!env.isProduction) return false;
  try {
    const clientOrigin = new URL(env.clientUrl).origin;
    const authUrl = new URL(env.betterAuthUrl);
    return authUrl.protocol === "https:" && clientOrigin !== authUrl.origin;
  } catch {
    return false;
  }
}

export const auth = betterAuth({
  appName: "PixelMart",
  secret: env.betterAuthSecret,
  baseURL: env.betterAuthUrl,
  advanced: isCrossSiteProduction()
    ? {
        defaultCookieAttributes: {
          sameSite: "none",
          secure: true,
          httpOnly: true,
        },
      }
    : undefined,
  database: mongodbAdapter(getDbHandle(), {
    client: getMongoClient(),
    // Atlas supports transactions, a standalone local MongoDB does not;
    // disabling keeps the same code working in both environments.
    transaction: false,
  }),
  trustedOrigins: [env.clientUrl],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    requireEmailVerification: false,
  },
  // Each provider activates only when both of its env vars are present,
  // so email/password login never depends on social credentials.
  // Account linking keeps Better Auth's safe defaults (no custom
  // trustedProviders): a social sign-in links to an existing account
  // only under the library's verified-email rules.
  socialProviders: {
    ...(env.googleClientId && env.googleClientSecret
      ? {
          google: {
            clientId: env.googleClientId,
            clientSecret: env.googleClientSecret,
          },
        }
      : {}),
    ...(env.githubClientId && env.githubClientSecret
      ? {
          github: {
            clientId: env.githubClientId,
            clientSecret: env.githubClientSecret,
          },
        }
      : {}),
  },
  user: {
    modelName: "users",
    fields: {
      image: "profileImage",
    },
    additionalFields: {
      role: { type: "string", required: false, defaultValue: "buyer", input: false },
      status: { type: "string", required: false, defaultValue: "active", input: false },
      phone: { type: "string", required: false, input: true },
      bio: { type: "string", required: false, input: true },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    // Access/refresh split, Better Auth style: the long-lived session
    // cookie (7 days, refreshed daily via updateAge) is the refresh
    // credential, while the signed cookie cache is the short-lived access
    // credential. With cookieCache enabled, get-session answers from the
    // signed `session_data` cookie for up to maxAge without a MongoDB
    // session lookup — on serverless that lookup dominated session-check
    // latency. 5 minutes keeps the staleness window small: role/block
    // changes may take up to maxAge to show in get-session, but verifyToken
    // always loads the fresh user record, so protected APIs enforce them
    // immediately. After maxAge the next get-session re-reads the database
    // session and re-issues the cache (the refresh step).
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Assignment password rule: >= 6 chars, >= 1 uppercase, >= 1 lowercase.
      if (ctx.path === "/sign-up/email") {
        const password = (ctx.body as { password?: unknown } | undefined)?.password;
        if (
          typeof password !== "string" ||
          password.length < 6 ||
          !/[A-Z]/.test(password) ||
          !/[a-z]/.test(password)
        ) {
          throw new APIError("BAD_REQUEST", {
            message:
              "Password must be at least 6 characters and contain at least one uppercase and one lowercase letter",
          });
        }
      }
    }),
  },
  plugins: [bearer(), jwt()],
});

export type Auth = typeof auth;
