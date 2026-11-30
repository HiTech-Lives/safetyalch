import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import MemberDossierClient from '@/components/MemberDossierClient';
import { getSession, can } from '@/lib/session';
import { getMemberDossier } from '@/lib/queries';

export const dynamic = 'force-dynamic';

export default async function MemberDossierPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const s = await getSession();
  const { id } = await params;

  const dossier = await getMemberDossier(s, id);
  if (!dossier) notFound();

  return (
    <>
      <PageHeader
        title={`${dossier.member.name} — 360° Account Dossier`}
        subtitle={`${dossier.member.industry || 'General Industry'} · ${dossier.member.city || ''} · Open multiple Member dossiers simultaneously across tabs`}
      >
        <Link href="/members" className="btn btn-sm">← All Members</Link>
        <Link href="/crm" className="btn btn-sm">CRM Hub</Link>
        <Link href="/reports" className="btn btn-sm">Reports Builder →</Link>
      </PageHeader>
      <div className="content">
        <MemberDossierClient
          dossier={dossier}
          canInternalNotes={can.viewInternalNotes(s)}
          canManageCrm={can.manageCrm(s)}
        />
      </div>
    </>
  );
}
