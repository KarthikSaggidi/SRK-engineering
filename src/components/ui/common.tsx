'use client';
import { Children, cloneElement, isValidElement } from 'react';
import { FileText, LoaderCircle, SearchX } from 'lucide-react';
import { Button } from './button';
export function Loading() {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" size={20} />
      <span>Loading workspace…</span>
      <div className="skeleton" />
      <div className="skeleton" />
      <div className="skeleton" />
    </div>
  );
}
export function Empty({
  title = 'No records yet',
  description = 'Your records will appear here.',
  action,
}: {
  title?: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <FileText size={25} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="empty">
      <SearchX size={28} />
      <h3>Unable to load this view</h3>
      <p role="alert">{message}</p>
      {retry && (
        <Button variant="outline" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}
export function Badge({ status }: { status: string }) {
  return (
    <span className={`badge badge-${status.toLowerCase()}`}>
      {status === 'DRAFT' ? 'saved' : status.replaceAll('_', ' ').toLowerCase()}
    </span>
  );
}
export function Field({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span>
        {label}
        {required && (
          <b aria-hidden="true" className="required">
            {' '}
            *
          </b>
        )}
      </span>
      {Children.map(children, (child) =>
        isValidElement<{ 'aria-label'?: string; 'aria-required'?: boolean }>(child) &&
        typeof child.type === 'string' &&
        ['input', 'textarea', 'select'].includes(child.type)
          ? cloneElement(child, {
              'aria-label': child.props['aria-label'] ?? label,
              'aria-required': required || undefined,
            })
          : child,
      )}
      {error && <small className="error-text">{error}</small>}
    </label>
  );
}
