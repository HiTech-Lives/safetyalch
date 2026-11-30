import { redirect } from 'next/navigation';
import Link from 'next/link';
import { PageHeader } from '@/components/ui';
import CrmHubManager from '@/components/CrmHubManager';
import { getSession, can } from '@/lib/session';
import { listCrmNotes, listCrmFlags, listMembers } from '@/lib/queries';

export const dynamic = 'force-dynamic';

export default async function CrmHubPage() {
  const s = await getSession();
  if (!can.manageCrm(s) && s.role !== 'viewer') redirect('/today');

  const [notes, flags, members] = await Promise.all([
    listCrmNotes(s, { limit: 250 }),
    listCrmFlags(s.tenantId),
    listMembers(s),
  ]);

  return (
    <>
      <PageHeader
        title="CRM, Account Notes & Pre-Visit Briefings"
        subtitle="Member, site, and historical interaction logs · Single-step drag-and-drop attachments · Field route briefings"
      >
        <Link href="/crm/directory" className="btn btn-sm">
          Contacts, Brokers &amp; Sources →
        </Link>
        <Link href="/members" className="btn btn-sm">
          Members &amp; Sites Directory →
        </Link>
      </PageHeader>
      <div className="content">
        <CrmHubManager
          notes={notes}
          flags={flags}
          members={members}
          canInternalNotes={can.viewInternalNotes(s)}
          canCreateFlags={can.createMember(s) || can.manageTaxonomy(s)}
        />
      </div>
    </>
  );
}
