import { z } from 'zod';
import { randomBytes, createHash } from 'node:crypto';
import { hash, compare } from 'bcryptjs';
import nodemailer from 'nodemailer';
import { db, transaction } from '@/lib/db';
import { passwordSchema } from '@/schemas';
import { AppError } from '@/lib/errors';
import { rateLimit } from '@/lib/rate-limit';
import { audit, type Actor } from './shared';
export async function forgotPassword(input: unknown) {
  const { email } = z.object({ email: z.email() }).parse(input);
  await rateLimit(
    `reset:${createHash('sha256').update(email.toLowerCase()).digest('hex')}`,
    3,
    3600,
  );
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (user?.active && process.env.SMTP_HOST) {
    const token = randomBytes(32).toString('hex');
    await db.passwordResetToken.create({
      data: {
        email: user.email,
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_PORT === '465',
      requireTLS: process.env.SMTP_REQUIRE_TLS !== 'false',
      disableFileAccess: true,
      disableUrlAccess: true,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    });
    await transporter.sendMail({
      from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
      to: user.email,
      subject: 'Reset your Document Desk password',
      text: `Reset your password within 30 minutes: ${process.env.APP_URL}/reset-password?token=${token}`,
    });
  }
  return { message: 'If the account is active, a reset link will be sent to its email address.' };
}
export async function resetPassword(input: unknown) {
  const v = z
    .object({ token: z.string().regex(/^[a-f0-9]{64}$/), password: passwordSchema })
    .parse(input);
  const tokenHash = createHash('sha256').update(v.token).digest('hex');
  const passwordHash = await hash(v.password, 12);
  return transaction(async (tx) => {
    const token = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!token || token.expiresAt < new Date())
      throw new AppError('This reset link is invalid or expired.');
    await tx.user.update({
      where: { email: token.email },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });
    await tx.passwordResetToken.deleteMany({ where: { email: token.email } });
    return { message: 'Password reset. Please sign in again.' };
  });
}
export async function updateProfile(input: unknown, actor: Actor) {
  const v = z
    .object({
      name: z.string().min(1).max(100),
      currentPassword: z.string().optional(),
      password: passwordSchema.optional(),
    })
    .parse(input);
  const user = await db.user.findUniqueOrThrow({ where: { id: actor.id } });
  if (v.password && (!v.currentPassword || !(await compare(v.currentPassword, user.passwordHash))))
    throw new AppError('Current password is incorrect.');
  const passwordHash = v.password ? await hash(v.password, 12) : undefined;
  return transaction(async (tx) => {
    await tx.user.update({
      where: { id: actor.id },
      data: {
        name: v.name,
        ...(passwordHash ? { passwordHash, sessionVersion: { increment: 1 } } : {}),
      },
    });
    await audit(tx, actor, 'PROFILE_UPDATED', 'User', actor.id);
    return { name: v.name, passwordChanged: !!v.password };
  });
}
