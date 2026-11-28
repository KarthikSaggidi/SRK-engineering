'use client';
import { useState } from 'react';
import { toast } from 'sonner';
import { Field } from '@/components/ui/common';
import { Button } from '@/components/ui/button';
import { api, send } from '@/lib/client';
export function InvoiceVehicleDates({
  id,
  receivedDate,
  deliveryDate,
  invoiceDate,
  editable,
}: {
  id: string;
  receivedDate: string;
  deliveryDate: string;
  invoiceDate: string;
  editable: boolean;
}) {
  const [received, setReceived] = useState(receivedDate),
    [delivery, setDelivery] = useState(deliveryDate),
    [busy, setBusy] = useState(false);
  return (
    <div>
      <div className="form-grid">
        <Field label="Vehicle received date">
          <input
            type="date"
            aria-label="Vehicle received date"
            value={received}
            disabled={!editable}
            onChange={(e) => setReceived(e.target.value)}
          />
        </Field>
        <Field label="Vehicle delivery date">
          <input
            type="date"
            aria-label="Vehicle delivery date"
            value={delivery}
            disabled={!editable}
            onChange={(e) => setDelivery(e.target.value)}
          />
        </Field>
      </div>
      <p className="inline-help">
        Form 22 A copies these dates. An empty delivery date uses the invoice date ({invoiceDate}).
      </p>
      {editable && (
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api(
                `/api/invoices/${id}/vehicle-dates`,
                send('POST', { receivedDate: received || null, deliveryDate: delivery || null }),
              );
              toast.success('Vehicle dates saved');
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Saving…' : 'Save vehicle dates'}
        </Button>
      )}
    </div>
  );
}
