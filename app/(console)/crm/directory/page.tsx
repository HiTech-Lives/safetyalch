import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import CrmDirectoryClient from '@/components/CrmDirectoryClient';
import { getSession, can } from '@/lib/session';
import { listCrmDirectory } from '@/lib/queries';

export const dynamic = 'force-dynamic';

export default async function CrmDirectoryPage() {
  const s = await getSession();
  if (!can.manageCrm(s) && s.role !== 'viewer') redirect('/today');

  const directory = await listCrmDirectory(s);

  return (
    <>
      <PageHeader
        title="CRM Contacts, Brokers & Program Directory"
        subtitle="Unified directory across Policyholder Contacts, Brokers/Agencies, Carriers/Captives, and assigned Member accounts"
      >
        <Link href="/crm" className="btn btn-sm">← CRM &amp; Account Notes</Link>
        <Link href="/members" className="btn btn-sm">Members &amp; Sites</Link>
      </PageHeader>
      <div className="content">
        <CrmDirectoryClient
          directory={directory}
          canManageCrm={can.manageCrm(s)}
        />
      </div>
    </>
  );
}
