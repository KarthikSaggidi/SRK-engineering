import type { DocumentData } from '@/types/domain';
export function dateOnly(value?: string | Date | null) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value?.slice(0, 10) || '';
}
export function invoicePurpose(data: DocumentData) {
  return data.items
    .map((item) => [item.name.trim(), item.description.trim()].filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n');
}
export function form22Dates(invoice: {
  date: string | Date;
  receivedDate?: string | Date | null;
  deliveryDate?: string | Date | null;
  data: DocumentData;
}) {
  return {
    receivedDate: dateOnly(invoice.receivedDate) || invoice.data.vehicle.receivedDate || '',
    deliveryDate:
      dateOnly(invoice.deliveryDate) || invoice.data.vehicle.deliveryDate || dateOnly(invoice.date),
  };
}
export function missingForm22Details(data: DocumentData, receivedDate: string) {
  return [
    !invoicePurpose(data).trim() && 'purpose / vehicle description',
    !data.vehicle.chassis?.trim() && 'chassis number',
    !(data.vehicle.engineNumber || data.vehicle.motorNumber)?.trim() && 'engine / motor number',
    !receivedDate && 'vehicle received date',
  ].filter(Boolean) as string[];
}
