import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import ReportsBuilderClient from '@/components/ReportsBuilderClient';
import { getSession, can } from '@/lib/session';
import { canSessionViewFees, getTenant, listMembers, listFieldStaff } from '@/lib/queries';
import { q } from '@/lib/db';
import { executeCombinatorialReport } from '@/lib/report-engine';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const s = await getSession();
  if (!can.viewReports(s)) redirect('/today');

  const [
    initialResult,
    { canViewFees },
    tenant,
    members,
    consultants,
    groups,
    jurisdictionRows,
    savedRows,
  ] = await Promise.all([
    executeCombinatorialReport(s, { presetId: 'aging_30_60_90_120' }),
    canSessionViewFees(s),
    getTenant(s),
    listMembers(s),
    listFieldStaff(s),
    q<any>('SELECT id, code, name FROM tenant_member_groups WHERE tenant_id=? ORDER BY sort_order, code', [s.tenantId]),
    q<{ jurisdiction: string }>(
      `SELECT DISTINCT st.jurisdiction
         FROM sites st
         JOIN members m ON m.id = st.member_id
        WHERE m.tenant_id=? AND st.jurisdiction IS NOT NULL
        ORDER BY st.jurisdiction`,
      [s.tenantId]
    ),
    q<any>(
      `SELECT sr.*, u.name AS author_name
         FROM saved_reports sr
         JOIN users u ON u.id = sr.created_by
        WHERE sr.tenant_id=? AND (sr.is_shared = 1 OR sr.created_by = ?)
        ORDER BY sr.created_at DESC`,
      [s.tenantId, s.user.id]
    ),
  ]);

  const savedPresets = savedRows.map(sr => ({
    ...sr,
    config: typeof sr.config_json === 'string' ? JSON.parse(sr.config_json) : sr.config_json,
  }));

  return (
    <>
      <PageHeader
        title="Combinatorial Reports, Pivot Analytics & Exports"
        subtitle="Build custom cross-module queries across 8 subjects, visualize 1–2D pivots, and export to Safe CSV, Multi-Tab Excel, or Print PDF"
      >
        <Link href="/crm" className="btn btn-sm">CRM Hub</Link>
        <Link href="/regulations" className="btn btn-sm">OSHA Connectors</Link>
      </PageHeader>
      <div className="content">
        <ReportsBuilderClient
          initialResult={initialResult}
          savedPresets={savedPresets}
          members={members}
          groups={groups}
          consultants={consultants}
          jurisdictions={jurisdictionRows.map(r => r.jurisdiction)}
          canViewFees={canViewFees}
          canCustomBuilder={can.useCustomReportBuilder(s)}
          canShareReports={can.shareReports(s)}
          tenantName={tenant.name}
          tenantLogo={tenant.logo_key || '/brand/logo.png'}
          tenantAccent={tenant.accent}
        />
      </div>
    </>
  );
}
