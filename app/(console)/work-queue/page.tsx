import { PageHeader } from '@/components/ui';
import WorkQueueManager from '@/components/WorkQueueManager';
import { getSession } from '@/lib/session';
import {
  listWorkJobs,
  listEngagements,
  listSourcesAndReferrals,
  listMembers,
  listFieldStaff,
  canSessionViewFees,
} from '@/lib/queries';

export const dynamic = 'force-dynamic';

export default async function WorkQueuePage() {
  const s = await getSession();
  const [jobs, engagements, { sources }, members, staff, { canViewFees }] = await Promise.all([
    listWorkJobs(s),
    listEngagements(s),
    listSourcesAndReferrals(s),
    listMembers(s),
    listFieldStaff(s),
    canSessionViewFees(s),
  ]);

  return (
    <>
      <PageHeader
        title="Work Queue"
        subtitle={
          canViewFees
            ? 'Every assignment from the day it comes in to the day it is billed · AI Email Intake · QC · 1-Click Billing'
            : 'Every assignment from intake to QC delivery · Budgeted & Logged Hours Tracking (Financial Fees Hidden)'
        }
      />
      <div className="content">
        <WorkQueueManager
          jobs={jobs}
          engagements={engagements}
          sources={sources}
          members={members}
          staff={staff}
          canViewFees={canViewFees}
          canApproveQc={s.permissions.has('team:qc.approve')}
        />
      </div>
    </>
  );
}

