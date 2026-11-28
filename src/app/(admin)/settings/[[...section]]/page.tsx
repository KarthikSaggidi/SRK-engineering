import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import { Settings } from '@/components/settings/settings';
export default async function SettingsPage({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const { section } = await params;
  const key = section?.[0] ?? 'general';
  if (key === 'whatsapp') redirect('/whatsapp');
  if (
    ![
      'general',
      'business',
      'templates',
      'sequences',
      'taxes',
      'banks',
      'payment-methods',
      'customers',
      'products',
      'terms',
      'custom-fields',
      'users',
      'notifications',
      'exports',
      'audit-logs',
      'profile',
    ].includes(key)
  )
    notFound();
  return (
    <Suspense>
      <Settings section={key} />
    </Suspense>
  );
}
