import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { permissions, can } from '@/lib/permissions';
import { setting } from '@/services/shared';
import { defaultGeneral } from '@/config/defaults';
import { Shell } from '@/components/layout/shell';
export const dynamic = 'force-dynamic';
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect('/login');
  return (
    <Shell
      preferences={await setting('general', defaultGeneral)}
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        permissions: permissions.filter((p) => can(user, p)),
      }}
    >
      {children}
    </Shell>
  );
}
