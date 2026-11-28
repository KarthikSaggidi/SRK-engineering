'use client';
import { ErrorState } from '@/components/ui/common';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <ErrorState
      message="This page could not be loaded. Your saved records are safe."
      retry={reset}
    />
  );
}
