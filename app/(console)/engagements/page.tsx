import { PageHeader } from '@/components/ui';
import EngagementsManager from '@/components/EngagementsManager';
import { getSession, can } from '@/lib/session';
import { listEngagements, listSourcesAndReferrals, listMembers, canSessionViewFees } from '@/lib/queries';

export const dynamic = 'force-dynamic';

export default async function EngagementsPage() {
  const s = await getSession();
  const [engagements, { sources, referrals }, members, { canViewFees }] = await Promise.all([
    listEngagements(s),
    listSourcesAndReferrals(s),
    listMembers(s),
    canSessionViewFees(s),
  ]);

  return (
    <>
      <PageHeader
        title={canViewFees ? 'Engagements & Program Budgets' : 'Engagements & Hours Utilization'}
        subtitle={
          canViewFees
            ? '3-tier loss control hierarchy (Carrier/Captive → Broker/Program Manager → Policyholder) and annual draw-down service plans'
            : '3-tier loss control programs tracked by Deliverables, Budgeted Hours & Logged Hours (Financial fees hidden)'
        }
      />
      <div className="content">
        <EngagementsManager
          engagements={engagements}
          sources={sources}
          referrals={referrals}
          members={members}
          canViewFees={canViewFees}
          canManageBilling={can.billJobs(s)}
        />
      </div>
    </>
  );
}

