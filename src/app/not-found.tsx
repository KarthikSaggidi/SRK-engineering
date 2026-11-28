import Link from 'next/link';
export default function NotFound() {
  return (
    <main className="empty">
      <h1>Page not found</h1>
      <p>This record or page may no longer be available.</p>
      <Link href="/dashboard" className="btn btn-primary">
        Open dashboard
      </Link>
    </main>
  );
}
