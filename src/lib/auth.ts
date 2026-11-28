import type { NextAuthOptions } from 'next-auth';
import { getServerSession } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { compare } from 'bcryptjs';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { db } from './db';
import { rateLimit } from './rate-limit';
import { can, type Permission } from './permissions';
import { AppError } from './errors';
export const authOptions: NextAuthOptions = {
  secret: process.env.AUTH_SECRET,
  session: { strategy: 'jwt', maxAge: 8 * 60 * 60 },
  pages: { signIn: '/login' },
  providers: [
    Credentials({
      name: 'Administrator',
      credentials: { email: { type: 'email' }, password: { type: 'password' } },
      async authorize(credentials) {
        const parsed = z
          .object({ email: z.email(), password: z.string().min(1).max(128) })
          .safeParse(credentials);
        if (!parsed.success) return null;
        const email = parsed.data.email.toLowerCase();
        try {
          await rateLimit(`login:${createHash('sha256').update(email).digest('hex')}`);
        } catch {
          return null;
        }
        const user = await db.user.findUnique({ where: { email } });
        const valid = await compare(
          parsed.data.password,
          user?.passwordHash ?? '$2b$12$wO4mm9N.RlT/KDR6fJwz5OvVITsxbA7oL9DGx9ydrL1FiX2JmnZ3e',
        );
        if (!user || !valid || !user.active) return null;
        await db.rateLimit.deleteMany({
          where: { key: `login:${createHash('sha256').update(email).digest('hex')}` },
        });
        await db.auditLog.create({
          data: {
            userId: user.id,
            userName: user.name,
            action: 'LOGIN',
            entityType: 'User',
            entityId: user.id,
          },
        });
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          sessionVersion: user.sessionVersion,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
        token.sessionVersion = (user as { sessionVersion?: number }).sessionVersion;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub ?? '';
        session.user.sessionVersion = Number(token.sessionVersion ?? -1);
      }
      return session;
    },
  },
  useSecureCookies: process.env.NODE_ENV === 'production',
};
export async function currentUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;
  const user = await db.user.findUnique({ where: { id: session.user.id } });
  if (!user?.active || user.sessionVersion !== session.user.sessionVersion) return null;
  return user;
}
export async function requireUser(permission: Permission = 'view') {
  const user = await currentUser();
  if (!user) throw new AppError('Please sign in to continue.', 401);
  if (!can(user, permission))
    throw new AppError('You do not have permission for this action.', 403);
  return user;
}
