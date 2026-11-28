export function documentFileName(
  doc: { kind: string; number: string | null; date: string | Date },
  companyName: string,
  linkedInvoice?: string,
) {
  const safe = (value: string) =>
    value
      .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);
  const [year, month, day] = (doc.date instanceof Date ? doc.date.toISOString() : doc.date)
    .slice(0, 10)
    .split('-');
  const name =
    doc.kind === 'QUOTATION'
      ? `${day}-${month}-${year} - quotation`
      : doc.kind === 'FORM22'
        ? `${linkedInvoice || doc.number || 'Unnumbered'}- FORM 22A`
        : `${doc.number || 'Unnumbered'}-${companyName || 'SRK ENGINEERING WORKS'}`;
  return `${safe(name)}.pdf`;
}
