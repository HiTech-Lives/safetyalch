import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import RegTable from '@/components/RegTable';
import OshaConnectorsHub from '@/components/OshaConnectorsHub';
import { getOptionalSession, getOptionalPlatformSession, can } from '@/lib/session';
import { listRegs, listJurisdictionPortals, listIndustryCatalog, listMembers } from '@/lib/queries';
import { getOshaClientState } from '@/lib/osha-connectors';
import { q } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function RegulationsPage() {
  const [s, ps] = await Promise.all([getOptionalSession(), getOptionalPlatformSession()]);
  if (!s && !ps) redirect('/login?next=/regulations');

  const tenantId = s?.tenantId ?? null;
  const [regs, portals, industries, oshaState, runs, inspections, submissions, members] = await Promise.all([
    listRegs(tenantId),
    listJurisdictionPortals(),
    listIndustryCatalog(tenantId),
    getOshaClientState(tenantId),
    q<any>(
      tenantId
        ? 'SELECT * FROM osha_sync_runs WHERE tenant_id = ? OR tenant_id IS NULL ORDER BY started_at DESC LIMIT 20'
        : 'SELECT * FROM osha_sync_runs WHERE tenant_id IS NULL ORDER BY started_at DESC LIMIT 20',
      tenantId ? [tenantId] : []
    ),
    tenantId
      ? q<any>(
          `SELECT oi.*, m.name AS member_name
             FROM osha_establishment_inspections oi
             LEFT JOIN members m ON m.id = oi.member_id
            WHERE oi.tenant_id=?
            ORDER BY oi.open_date DESC, oi.pulled_at DESC LIMIT 40`,
          [tenantId]
        )
      : Promise.resolve([]),
    tenantId
      ? q<any>(
          `SELECT s300.*, m.name AS member_name
             FROM osha_300a_submissions s300
             JOIN members m ON m.id = s300.member_id
            WHERE s300.tenant_id=?
            ORDER BY s300.calendar_year DESC, s300.created_at DESC LIMIT 40`,
          [tenantId]
        )
      : Promise.resolve([]),
    s ? listMembers(s) : Promise.resolve([]),
  ]);

  const canGlobal = Boolean(ps?.permissions.has('platform:regulations.global_manage'));
  const canSupplemental = Boolean(s && (can.manageSupplementalRegs(s) || can.editFormsAndRegs(s)));
  const canManageOsha = Boolean((s && can.manageOsha(s)) || canGlobal);

  return (
    <>
      <PageHeader
        title="56-Jurisdiction Regulation Engine & Citations"
        subtitle="Real-time retrievable statutory portals across all 50 States, D.C. & 5 Territories, Shield Industry overlays, and 7-year immutable citation library"
      />
      <div className="content">
        <OshaConnectorsHub
          initialState={oshaState}
          runs={runs}
          inspections={inspections}
          submissions={submissions}
          members={members}
          canManageOsha={canManageOsha}
          hasTeamWorkspace={Boolean(s)}
        />
        <RegTable
          regs={regs}
          portals={portals}
          industries={industries}
          canGlobal={canGlobal}
          canSupplemental={canSupplemental}
          hasTeamWorkspace={Boolean(s)}
        />
        <p className="note">
          Entries are never edited in place once verified. A regulatory change creates a new entry and marks the prior
          clause superseded, preserving exact verbatim text on historical inspection reports across the full 7-year
          retention period.
        </p>
      </div>
    </>
  );
}
