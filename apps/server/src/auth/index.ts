import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin, anonymous, bearer } from "better-auth/plugins";
import { APIError, getSessionFromCtx } from "better-auth/api";
import { and, eq, lt } from "drizzle-orm";
import type { ServerConfig } from "../config.ts";
import type { AppDatabase } from "../db/client.ts";
import { account as accountTable, schema, session as sessionTable, user as userTable } from "../db/schema.ts";
import { transferAnonOwnership } from "./anon-migration.ts";
import { adminRole, ac, memberRole, normalizeRole, ownerRole, type AuthUser } from "./rbac.ts";

export const ANON_EMAIL_DOMAIN = "anon.ardia.dev";

const OAUTH_PROVIDERS = new Set(["google", "github"]);

export function shouldRevokeOnOAuthLink(link: {
  providerId: string;
  userId: string;
  localEmailVerified: boolean;
  linkingSessionUserId: string | null;
}): boolean {
  if (!OAUTH_PROVIDERS.has(link.providerId)) return false;
  if (link.localEmailVerified) return false;
  return link.linkingSessionUserId !== link.userId;
}

async function revokePasswordAndPriorSessions(db: AppDatabase, userId: string, linkedAt: Date): Promise<void> {
  await db
    .delete(accountTable)
    .where(and(eq(accountTable.userId, userId), eq(accountTable.providerId, "credential")));
  await db.delete(sessionTable).where(and(eq(sessionTable.userId, userId), lt(sessionTable.createdAt, linkedAt)));
}

function isVerifiedOwnerEmail(
  raw: { email?: unknown; emailVerified?: unknown; isAnonymous?: unknown },
  config: ServerConfig,
): boolean {
  if (raw.isAnonymous === true || raw.emailVerified !== true) return false;
  const email = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
  return Boolean(email) && config.ownerEmails.includes(email);
}

async function promoteVerifiedOwner(db: AppDatabase, config: ServerConfig, userId: string): Promise<void> {
  if (config.ownerEmails.length === 0) return;
  const rows = await db.select().from(userTable).where(eq(userTable.id, userId)).limit(1);
  const row = rows[0];
  if (!row || row.role === "owner" || row.banned) return;
  if (!isVerifiedOwnerEmail(row, config)) return;
  await db
    .update(userTable)
    .set({ role: "owner", updatedAt: new Date() })
    .where(eq(userTable.id, userId));
}

export function createAuth(db: AppDatabase, config: ServerConfig) {
  const socialProviders: Record<string, { clientId: string; clientSecret: string }> = {};
  if (config.googleClientId && config.googleClientSecret) {
    socialProviders.google = {
      clientId: config.googleClientId,
      clientSecret: config.googleClientSecret,
    };
  }
  if (config.githubClientId && config.githubClientSecret) {
    socialProviders.github = {
      clientId: config.githubClientId,
      clientSecret: config.githubClientSecret,
    };
  }

  return betterAuth({
    appName: "Ardia",
    database: drizzleAdapter(db, { provider: "pg", schema }),
    secret: config.betterAuthSecret,
    baseURL: config.publicUrl,
    basePath: "/api/auth",
    trustedOrigins: config.trustedOrigins,
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      requireEmailVerification: false,
    },
    socialProviders,
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: [],
        requireLocalEmailVerified: false,
        allowDifferentEmails: false,
      },
    },
    user: {
      additionalFields: {
        analyticsOptIn: {
          type: "boolean",
          required: false,
          defaultValue: true,
          input: true,
        },
        legacyInstallId: {
          type: "string",
          required: false,
          input: false,
        },
      },
    },
    plugins: [
      anonymous({
        emailDomainName: ANON_EMAIL_DOMAIN,
        onLinkAccount: async ({ anonymousUser, newUser }) => {
          await transferAnonOwnership(db, anonymousUser.user.id, newUser.user.id);
        },
      }),
      admin({
        ac,
        roles: {
          owner: ownerRole,
          admin: adminRole,
          member: memberRole,
        },
        defaultRole: "member",
        adminRoles: ["admin", "owner"],
      }),
      bearer(),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (incoming) => {
            const raw = incoming as Record<string, unknown>;
            const email = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
            if (raw.isAnonymous !== true && email.endsWith(`@${ANON_EMAIL_DOMAIN}`)) {
              throw new APIError("BAD_REQUEST", { message: "This email domain is reserved" });
            }
            const role = isVerifiedOwnerEmail(raw, config) ? "owner" : "member";
            const analyticsOptIn = typeof raw.analyticsOptIn === "boolean" ? raw.analyticsOptIn : true;
            return {
              data: {
                ...incoming,
                role,
                analyticsOptIn,
              },
            };
          },
        },
      },
      account: {
        create: {
          after: async (created, context) => {
            const userId = String(created.userId);
            const rows = await db.select().from(userTable).where(eq(userTable.id, userId)).limit(1);
            const linkingSession = context
              ? await getSessionFromCtx(context as unknown as Parameters<typeof getSessionFromCtx>[0]).catch(() => null)
              : null;
            const revoke = shouldRevokeOnOAuthLink({
              providerId: String(created.providerId),
              userId,
              localEmailVerified: rows[0]?.emailVerified === true,
              linkingSessionUserId: linkingSession?.user?.id ?? null,
            });
            if (!revoke) return;
            await revokePasswordAndPriorSessions(db, userId, new Date(created.createdAt ?? Date.now()));
          },
        },
      },
      session: {
        create: {
          before: async (incoming) => {
            await promoteVerifiedOwner(db, config, String(incoming.userId));
            return { data: incoming };
          },
        },
      },
    },
    rateLimit: {
      customRules: {
        "/get-session": false,
      },
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["fly-client-ip", "x-real-ip", "x-forwarded-for"],
      },
      useSecureCookies: config.publicUrl.startsWith("https://"),
      crossSubDomainCookies: config.authCookieDomain
        ? { enabled: true, domain: config.authCookieDomain }
        : undefined,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
      },
    },
  });
}

export type AppAuth = ReturnType<typeof createAuth>;

export async function getSessionUser(auth: AppAuth, headers: Headers): Promise<AuthUser | null> {
  const result = await auth.api.getSession({ headers });
  if (!result?.user) return null;
  const raw = result.user as Record<string, unknown>;
  return {
    id: String(raw.id),
    email: typeof raw.email === "string" ? raw.email : "",
    name: typeof raw.name === "string" ? raw.name : "",
    role: normalizeRole(raw.role),
    emailVerified: Boolean(raw.emailVerified),
    isAnonymous: Boolean(raw.isAnonymous),
    banned: Boolean(raw.banned),
    analyticsOptIn: typeof raw.analyticsOptIn === "boolean" ? raw.analyticsOptIn : true,
    legacyInstallId: typeof raw.legacyInstallId === "string" ? raw.legacyInstallId : null,
  };
}

export async function lookupAuthUserById(db: AppDatabase, id: string): Promise<AuthUser | null> {
  const rows = await db.select().from(userTable).where(eq(userTable.id, id)).limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: normalizeRole(row.role),
    emailVerified: row.emailVerified,
    isAnonymous: row.isAnonymous,
    banned: row.banned,
    analyticsOptIn: row.analyticsOptIn,
    legacyInstallId: row.legacyInstallId,
  };
}
