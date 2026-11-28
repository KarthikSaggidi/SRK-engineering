import { documentSnapshot } from './documents';
import { htmlDocument, renderDocument } from '@/lib/renderer';
import { generatePDF } from '@/lib/pdf';
import type { Kind } from '@/types/domain';
import { documentFileName } from '@/lib/document-file-name';
export async function documentPDF(id: string) {
  const { doc, snapshot } = await documentSnapshot(id, true);
  const html =
    snapshot.renderedHtml ??
    htmlDocument(
      renderDocument(
        {
          ...doc,
          kind: doc.kind as Kind,
          date: doc.date.toISOString(),
          dueDate: doc.dueDate?.toISOString() ?? null,
        },
        snapshot,
      ),
      snapshot.template,
    );
  const output =
    doc.status === 'CANCELLED'
      ? html.replace(
          '<body>',
          '<body><div style="font-weight:bold;color:#a33;padding:15px">CANCELLED DOCUMENT</div>',
        )
      : html;
  return {
    buffer: await generatePDF(output, snapshot.template),
    name: documentFileName(doc, snapshot.company.name, snapshot.data.vehicle.linkedInvoice),
  };
}
