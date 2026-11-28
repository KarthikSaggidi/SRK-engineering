import { redirect, notFound } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { documentSnapshot } from '@/services/documents';
import { renderDocument, templateCSS } from '@/lib/renderer';
import type { Kind } from '@/types/domain';
import { PrintDocument } from '@/components/document-preview/print-document';
import { documentFileName } from '@/lib/document-file-name';
export const dynamic = 'force-dynamic';
export default async function PrintPage({
  params,
}: {
  params: Promise<{ module: string; id: string }>;
}) {
  if (!(await currentUser())) redirect('/login');
  const { module, id } = await params;
  if (!['invoices', 'quotations', 'form22'].includes(module)) notFound();
  const { doc, snapshot } = await documentSnapshot(id, true);
  const html =
    snapshot.renderedBody ??
    renderDocument(
      {
        ...doc,
        kind: doc.kind as Kind,
        date: doc.date.toISOString(),
        dueDate: doc.dueDate?.toISOString() ?? null,
      },
      snapshot,
    );
  return (
    <PrintDocument
      html={
        doc.status === 'CANCELLED'
          ? '<div style="font-weight:bold;color:#a33">CANCELLED DOCUMENT</div>' + html
          : html
      }
      css={snapshot.renderedCSS ?? templateCSS(snapshot.template)}
      config={snapshot.template}
      filename={documentFileName(doc, snapshot.company.name, snapshot.data.vehicle.linkedInvoice)}
    />
  );
}
