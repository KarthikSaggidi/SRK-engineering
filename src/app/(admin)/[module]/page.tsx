import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { DocumentList } from '@/components/data-table/document-list';
import { Payments } from '@/components/payments/payments';
export default async function ModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  if (module === 'payments')
    return (
      <Suspense>
        <Payments />
      </Suspense>
    );
  if (!['invoices', 'quotations', 'form22'].includes(module)) notFound();
  return (
    <Suspense>
      <DocumentList module={module} />
    </Suspense>
  );
}
