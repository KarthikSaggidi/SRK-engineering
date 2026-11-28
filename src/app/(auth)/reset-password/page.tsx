import { Suspense } from 'react';
import { AuthForm } from '@/components/layout/auth-form';
export default function Reset() {
  return (
    <Suspense>
      <AuthForm mode="reset" />
    </Suspense>
  );
}
