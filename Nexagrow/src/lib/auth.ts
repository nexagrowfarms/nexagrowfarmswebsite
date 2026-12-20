import { AuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";
import type { OAuthConfig, OAuthUserConfig } from "next-auth/providers/oauth";
import { connectDB } from "@/lib/db";
// import User, { IUser } from "../models/User";
import User, { IUser, UserRole } from "./User";

import { createHash } from 'node:crypto';
import bcrypt from "bcryptjs";

import { isStaff } from './roles';
import { enrolledKey, verifyStaffCode } from './staffMfa';

// Extend the Session, User, and JWT types to include id and role
declare module "next-auth" {
  interface Session {
    user: {
      id?: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
      role?: UserRole;
      needsMfa?: boolean;
      needsEnrollment?: boolean;
      authMethod?: string;
      signedInAt?: number;
      staffId?: string;
      accessVersion?: number;
    };
  }

  interface User {
    role?: UserRole;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    staffId?: string;
    accessVersion?: number;
    needsMfa?: boolean;
    needsEnrollment?: boolean;
    authMethod?: string;
    signedInAt?: number;
    mfaUntil?: number;
    mfaKeyId?: string;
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
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? [GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: { scope: "openid profile email" },
      },
    })] : []),
    ...(process.env.YAHOO_CLIENT_ID && process.env.YAHOO_CLIENT_SECRET ? [YahooProvider({
      clientId: process.env.YAHOO_CLIENT_ID!,
      clientSecret: process.env.YAHOO_CLIENT_SECRET!,
    })] : []),
    CredentialsProvider({
      id: "credentials",
      name: "Email & Password",
      credentials: {
        email: { label: "Email", type: "email", placeholder: "name@example.com" },
        password: { label: "Password", type: "password", placeholder: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }
        try {
          if (!await connectDB()) throw new Error('Database unavailable');
          const user = await User.findOne({
            email: credentials.email.toLowerCase().trim(),
          }).lean<IUser | null>();
          if (!user) {
            return null;
          }
          if (!user?.password || Buffer.byteLength(credentials.password, 'utf8') > 72) {
            return null;
          }
          const ok = await bcrypt.compare(credentials.password, user.password);
          if (!ok) {
            return null;
          }
          return {
            id: String(user._id),
            email: user.email,
            name: user.name ?? user.email,
            image: user.image ?? null,
            role: "user",
          };
        } catch (err) {
          console.error('[Auth] Sign-in unavailable', err instanceof Error ? err.name : 'Unknown');
          throw new Error('SignInUnavailable');
        }
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === 'credentials') return true;
      if (!user.email || !account || !['google', 'yahoo'].includes(account.provider) ||
          (profile as { email_verified?: boolean } | undefined)?.email_verified !== true || !account.providerAccountId) return false;
      try {
        if (!await connectDB()) return false;
        const email = user.email.toLowerCase().trim();
        const existing = await User.findOne({ email }).lean<IUser | null>();
        const providerSubject = account.providerAccountId;
        if (!existing) {
          await User.create({ email, providerSubject, name: user.name, image: user.image,
            provider: account.provider, emailVerified: true, role: 'user' });
          return true;
        }
        if (existing.provider !== account.provider) {
          if (account.provider !== 'google' || existing.provider !== 'credentials') return false;
          // A verified Google identity can claim a password account. Discard an
          // unverified password to prevent a pre-registered account takeover.
          const linked = await User.updateOne({
            _id: existing._id, provider: 'credentials',
            emailVerified: existing.emailVerified ?? { $ne: true },
            $or: [{ googleSubject: null }, { googleSubject: providerSubject }],
          }, { $set: { googleSubject: providerSubject, emailVerified: true },
            ...(!existing.emailVerified ? { $unset: { password: 1 }, $inc: { accessVersion: 1 } } : {}) });
          return linked.matchedCount === 1;
        }
        const linked = await User.updateOne({
          _id: existing._id, provider: account.provider,
          $or: [{ providerSubject: null }, { providerSubject }],
        }, { $set: { providerSubject, emailVerified: true } });
        return linked.matchedCount === 1;
      } catch {
        return false;
      }
    },
    async jwt({ token, user, account, trigger, session }) {
      token.role = 'user';
      token.needsMfa = false;
      token.needsEnrollment = false;
      if (user) {
        token.authMethod = account?.provider;
        token.signedInAt = Date.now();
        token.id = user.id;
        token.sub = user.id;
        delete token.mfaUntil;
        delete token.mfaKeyId;
        delete token.staffId;
      }
      const email = (user?.email ?? token.email)?.toLowerCase().trim();
      try {
        if (!email || !await connectDB()) throw new Error();
        const dbUser = await User.findOne({ email })
          .select('provider providerSubject googleSubject role accessVersion password emailVerified').lean<IUser | null>();
        if (!dbUser) throw new Error();
        const id = String(dbUser._id);
        if (account && user) {
          // Keep the original commerce ID for existing OAuth accounts and password accounts.
          token.id = token.sub = dbUser.provider === 'credentials' ? id : dbUser.providerSubject || id;
          token.accessVersion = dbUser.accessVersion ?? 0;
        } else if ((token.accessVersion ?? 0) !== (dbUser.accessVersion ?? 0)) {
          delete token.id;
          delete token.sub;
          delete token.email;
          throw new Error();
        }
        if (!dbUser.emailVerified || !isStaff(dbUser.role)) throw new Error();
        if (account && (account.provider === 'credentials' ? !!dbUser.password && user.id === id :
            (account.provider === dbUser.provider && account.providerAccountId === dbUser.providerSubject || account.provider === 'google' && account.providerAccountId === dbUser.googleSubject))) {
          token.staffId = id;
          token.accessVersion = dbUser.accessVersion ?? 0;
        }
        if (token.staffId !== id || token.accessVersion !== (dbUser.accessVersion ?? 0)) throw new Error();
        const key = await enrolledKey(id);
        if (!key) {
          token.needsMfa = true;
          token.needsEnrollment = true;
          delete token.mfaUntil;
          delete token.mfaKeyId;
          return token;
        }
        // Rotating a staff key must invalidate challenges completed with the previous key.
        const keyId = createHash('sha256').update(key).digest('hex');
        if (token.mfaKeyId !== keyId) delete token.mfaUntil;
        if (trigger === 'update' && await verifyStaffCode(id, key, session?.code)) {
          token.mfaKeyId = keyId;
          token.mfaUntil = Date.now() + 8 * 3600000;
        }
        if ((token.mfaUntil ?? 0) > Date.now()) token.role = dbUser.role;
        else token.needsMfa = true;
      } catch {
        delete token.mfaUntil;
        delete token.mfaKeyId;
        delete token.staffId;
      }
      return token;
    },
    async session({ session, token }) {
      if (session?.user) {
        session.user.id = (token.sub ?? token.id) as string;
        session.user.needsMfa = token.needsMfa;
        session.user.needsEnrollment = token.needsEnrollment;
        session.user.authMethod = token.authMethod;
        session.user.signedInAt = token.signedInAt;
        session.user.staffId = token.staffId;
        session.user.accessVersion = token.accessVersion;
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
