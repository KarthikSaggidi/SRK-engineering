'use client';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { Files, ShieldCheck, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { api, send } from '@/lib/client';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/common';
export function AuthForm({ mode }: { mode: 'login' | 'forgot' | 'reset' }) {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ email: string; password: string }>();
  const [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const router = useRouter();
  return (
    <main className="auth-shell">
      <div className="auth-brand">
        <div className="brand-mark">
          <Files size={24} />
        </div>
        <strong>
          SRK<span>DOCUMENT DESK</span>
        </strong>
      </div>
      <section className="auth-card">
        <span className="eyebrow">YOUR BUSINESS, IN ORDER</span>
        <h1>
          {mode === 'login'
            ? 'Welcome back'
            : mode === 'forgot'
              ? 'Reset your password'
              : 'Choose a new password'}
        </h1>
        <p className="muted">
          {mode === 'login'
            ? 'Sign in to your document and billing workspace.'
            : mode === 'forgot'
              ? 'We’ll email a secure link to your administrator account.'
              : 'Use at least 12 characters with uppercase, lowercase and a number.'}
        </p>
        <form
          onSubmit={handleSubmit(async (v) => {
            setError('');
            try {
              if (mode === 'login') {
                const result = await signIn('credentials', {
                  email: v.email,
                  password: v.password,
                  redirect: false,
                });
                if (result?.error)
                  throw new Error(
                    'The email or password is incorrect, or the account is inactive.',
                  );
                router.push('/dashboard');
                router.refresh();
              } else if (mode === 'forgot') {
                const result = await api<{ message: string }>(
                  '/api/account/forgot',
                  send('POST', { email: v.email }),
                );
                setMessage(result.message);
              } else {
                const token = new URLSearchParams(window.location.search).get('token');
                await api('/api/account/reset', send('POST', { token, password: v.password }));
                setMessage('Password reset. You can now sign in.');
              }
            } catch (e) {
              setError((e as Error).message);
            }
          })}
        >
          {mode !== 'reset' && (
            <Field label="Email address" required error={errors.email?.message}>
              <input
                type="email"
                autoComplete="username"
                placeholder="you@company.com"
                {...register('email', { required: 'Enter your email address' })}
              />
            </Field>
          )}
          {mode !== 'forgot' && (
            <Field
              label={mode === 'reset' ? 'New password' : 'Password'}
              required
              error={errors.password?.message}
            >
              <input
                type="password"
                autoComplete={mode === 'reset' ? 'new-password' : 'current-password'}
                {...register('password', {
                  required: 'Enter your password',
                  minLength:
                    mode === 'reset'
                      ? { value: 12, message: 'Use at least 12 characters' }
                      : undefined,
                })}
              />
            </Field>
          )}
          {mode === 'login' && (
            <Link className="auth-forgot" href="/forgot-password">
              Forgot password?
            </Link>
          )}
          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}
          {message && (
            <div className="success-box" role="status">
              {message}
            </div>
          )}
          <Button disabled={isSubmitting} className="full">
            {isSubmitting && <LoaderCircle size={16} className="spin" />}
            {mode === 'login'
              ? 'Sign in to workspace'
              : mode === 'forgot'
                ? 'Send reset link'
                : 'Reset password'}
          </Button>
        </form>
        {mode !== 'login' && (
          <Link className="text-link" href="/login">
            Back to sign in
          </Link>
        )}
      </section>
      <p className="auth-note">
        <ShieldCheck size={15} /> Secure administrator access · SRK Document Desk
      </p>
    </main>
  );
}
