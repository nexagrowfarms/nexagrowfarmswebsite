import { AuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";
import type { OAuthConfig, OAuthUserConfig } from "next-auth/providers/oauth";
import { connectDB } from "@/lib/db";
// import User, { IUser } from "../models/User";
import User, { IUser, UserRole } from "./User";

import bcrypt from "bcryptjs";

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  const adminEmails = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return adminEmails.includes(normalized);
}

// Extend the Session, User, and JWT types to include id and role
declare module "next-auth" {
  interface Session {
    user: {
      id?: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
      role?: UserRole;
    };
  }

  interface User {
    role?: UserRole;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: UserRole;
  }
}

// Yahoo OAuth2 profile (OpenID Connect userinfo response)
interface YahooProfile {
  sub: string;
  name?: string;
  email?: string;
  picture?: string;
  given_name?: string;
  family_name?: string;
}

// Custom Yahoo provider for NextAuth
// Yahoo requires HTTP Basic Auth at token endpoint; NextAuth default sends credentials in body.
function YahooProvider(options: OAuthUserConfig<YahooProfile>): OAuthConfig<YahooProfile> {
  const redirectUri = `${process.env.NEXTAUTH_URL}/api/auth/callback/yahoo`;
  return {
    id: "yahoo",
    name: "Yahoo",
    type: "oauth",

    authorization: {
      url: "https://api.login.yahoo.com/oauth2/request_auth",
      params: {
        scope: "openid email",
        redirect_uri: redirectUri,
      },
    },

    token: {
      url: "https://api.login.yahoo.com/oauth2/get_token",
      async request({ params }) {
        const clientId = process.env.YAHOO_CLIENT_ID ?? "";
        const clientSecret = process.env.YAHOO_CLIENT_SECRET ?? "";
        const response = await fetch("https://api.login.yahoo.com/oauth2/get_token", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization:
              "Basic " +
              Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
          },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code: (params.code as string) ?? "",
            redirect_uri: redirectUri,
          }),
        });
        const tokens = await response.json();
        if (!response.ok) {
          throw new Error(JSON.stringify(tokens));
        }
        return { tokens };
      },
    },

    userinfo: "https://api.login.yahoo.com/openid/v1/userinfo",

    profile(profile: YahooProfile) {
      return {
        id: profile.sub,
        name: profile.name ?? profile.given_name ?? profile.email ?? null,
        email: profile.email ?? null,
        image: profile.picture ?? null,
      };
    },

    ...options,
  };
}
export const authOptions: AuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: { scope: "openid profile email" },
      },
    }),
    YahooProvider({
      clientId: process.env.YAHOO_CLIENT_ID!,
      clientSecret: process.env.YAHOO_CLIENT_SECRET!,
    }),
    CredentialsProvider({
      id: "credentials",
      name: "Email & Password",
      credentials: {
        email: { label: "Email", type: "email", placeholder: "name@example.com" },
        password: { label: "Password", type: "password", placeholder: "password" },
      },
      async authorize(credentials) {
        console.log("[Auth] authorize called", { email: credentials?.email ? "***" : undefined });
        if (!credentials?.email || !credentials?.password) {
          console.log("[Auth] Missing email or password");
          return null;
        }
        try {
          await connectDB();
          const user = await User.findOne({
            email: credentials.email.toLowerCase().trim(),
          }).lean<IUser | null>();
          if (!user) {
            console.log("[Auth] No user found for email");
            return null;
          }
          if (!user?.password) {
            console.log("[Auth] User has no password (OAuth-only account?)");
            return null;
          }
          const ok = await bcrypt.compare(credentials.password, user.password);
          if (!ok) {
            console.log("[Auth] Password mismatch");
            return null;
          }
          console.log("[Auth] Credentials valid, returning user id:", user._id);
          const role: UserRole =
            user.role === "admin" && user.emailVerified === true ? "admin" : "user";
          return {
            id: String(user._id),
            email: user.email,
            name: user.name ?? user.email,
            image: user.image ?? null,
            role,
          };
        } catch (err) {
          console.error("[Auth] authorize error", err);
          return null;
        }
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google" || account?.provider === "yahoo") {
        const emailVerified = (profile as { email_verified?: boolean } | undefined)?.email_verified;
        if (account.provider === "google" && emailVerified !== true) {
          return false;
        }
        if (emailVerified === false) {
          return false;
        }
        if (user?.email) {
          try {
            await connectDB();
            const normalizedEmail = user.email.toLowerCase().trim();
            const existing = await User.findOne({ email: normalizedEmail }).lean<IUser | null>();
            if (!existing) {
              await User.create({
                email: normalizedEmail,
                name: user.name ?? null,
                image: user.image ?? null,
                provider: account.provider,
                emailVerified: true,
                role: isAdminEmail(normalizedEmail) ? "admin" : "user",
              });
            } else if (!existing.emailVerified && existing.provider === account.provider) {
              await User.updateOne({ _id: existing._id }, { $set: { emailVerified: true } });
            }
          } catch (err) {
            console.error("[Auth] Failed to persist OAuth user", err);
          }
        }
      }
      return true;
    },
    async jwt({ token, user, account }) {
      if (user) {
        token.id = user.id;
      }
      const email = (user?.email ?? token.email)?.toLowerCase().trim();
      if (email) {
        try {
          await connectDB();
          const dbUser = await User.findOne({ email })
            .select("role emailVerified provider")
            .lean<{ role?: UserRole; emailVerified?: boolean; provider?: string } | null>();
          const isVerified = dbUser?.emailVerified === true || (dbUser?.provider && dbUser.provider !== "credentials");
          token.role = dbUser?.role === "admin" && isVerified ? "admin" : "user";
        } catch {
          token.role = "user";
        }
      } else {
        token.role = "user";
      }
      if (account?.provider === "credentials" && user?.id) token.sub = user.id;
      return token;
    },
    async session({ session, token }) {
      if (session?.user) {
        session.user.id = (token.sub ?? token.id) as string;
        session.user.role = token.role ?? "user";
      }
      return session;
    },
  },
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  pages: {
    signIn: "/login",
  },
  secret: process.env.NEXTAUTH_SECRET,
};
