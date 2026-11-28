import { currentUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { BackButton } from '@/components/ui/back-button';
import { ErrorState } from '@/components/ui/common';
import { WhatsAppWorkspace } from '@/components/whatsapp/workspace';

export default async function WhatsAppPage() {
  const user = await currentUser();
  return (
    <>
      <BackButton href="/dashboard" label="Back to dashboard" />
      <div className="page-heading">
        <div>
          <h1>WhatsApp</h1>
          <p>Connect your account, chat with customers, and share documents.</p>
        </div>
      </div>
      {user && can(user, 'whatsapp') ? (
        <WhatsAppWorkspace />
      ) : (
        <ErrorState message="You do not have permission to access WhatsApp." />
      )}
    </>
  );
}
