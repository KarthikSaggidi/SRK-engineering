import { notFound } from 'next/navigation';
import { DocumentEditor } from '@/components/document-editor/editor';
export default async function EditorPage({
  params,
}: {
  params: Promise<{ module: string; id: string }>;
}) {
  const { module, id } = await params;
  if (!['invoices', 'quotations', 'form22'].includes(module)) notFound();
  return <DocumentEditor module={module} id={id} />;
}
