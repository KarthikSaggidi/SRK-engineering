'use client';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { api, send } from '@/lib/client';
import { Modal } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/common';
import type { Master } from '@/types/domain';
export function MasterDialog({
  type,
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  type: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initial?: Master | null;
  onSaved: (v: Master) => void;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`${initial ? 'Edit' : 'New'} ${type === 'customers' ? 'customer' : 'product / service'}`}
      wide
    >
      {open && (
        <MasterForm
          key={initial?.id ?? 'new'}
          type={type}
          initial={initial}
          onSaved={(v) => {
            onSaved(v);
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />
      )}
    </Modal>
  );
}
function MasterForm({
  type,
  initial,
  onSaved,
  onCancel,
}: {
  type: string;
  initial?: Master | null;
  onSaved: (v: Master) => void;
  onCancel: () => void;
}) {
  const customer = type === 'customers';
  const defaults: Record<string, unknown> = customer
    ? {
        name: '',
        companyName: '',
        email: '',
        phone: '',
        gstin: '',
        pan: '',
        state: '',
        city: '',
        pin: '',
        country: 'India',
        billingAddress: '',
        shippingAddress: '',
        customerType: 'Business',
        contactPerson: '',
        notes: '',
        active: true,
      }
    : {
        name: '',
        sku: '',
        price: '0',
        taxRate: '0',
        description: '',
        hsn: '',
        unit: 'Nos',
        inclusive: false,
        active: true,
      };
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<Record<string, unknown>>({
    defaultValues: {
      ...defaults,
      ...initial?.data,
      ...(initial ? { name: initial.name, active: initial.active } : {}),
    },
  });
  const [error, setError] = useState('');
  const fields = customer
    ? [
        'name',
        'companyName',
        'email',
        'phone',
        'contactPerson',
        'gstin',
        'pan',
        'state',
        'city',
        'pin',
        'country',
      ]
    : ['name', 'sku', 'price', 'taxRate', 'hsn', 'unit'];
  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        try {
          const result = await api<Master>(
            `/api/${type}${initial ? '/' + initial.id : ''}`,
            send(initial ? 'PATCH' : 'POST', values),
          );
          toast.success('Record saved');
          onSaved(result);
        } catch (e) {
          setError((e as Error).message);
        }
      })}
    >
      <div className="form-grid">
        {fields.map((k) => (
          <Field
            key={k}
            label={k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}
            required={k === 'name' || k === 'sku'}
          >
            <input
              type={k === 'email' ? 'email' : k === 'price' || k === 'taxRate' ? 'number' : 'text'}
              step="0.01"
              {...register(k, { required: k === 'name' || k === 'sku' })}
            />
          </Field>
        ))}
      </div>
      {(customer ? ['billingAddress', 'shippingAddress', 'notes'] : ['description']).map((k) => (
        <Field key={k} label={k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}>
          <textarea {...register(k)} />
        </Field>
      ))}
      <label className="checkbox-row">
        <input type="checkbox" {...register('active')} /> Active
      </label>
      {!customer && (
        <label className="checkbox-row">
          <input type="checkbox" {...register('inclusive')} /> Price includes tax
        </label>
      )}
      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}
      <div className="form-actions">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={isSubmitting}>Save {customer ? 'customer' : 'product'}</Button>
      </div>
    </form>
  );
}
