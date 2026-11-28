'use client';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
export function BackButton({ href, label = 'Back' }: { href: string; label?: string }) {
  return (
    <Link href={href} className="btn btn-ghost btn-sm">
      <ArrowLeft size={15} />
      {label}
    </Link>
  );
}
