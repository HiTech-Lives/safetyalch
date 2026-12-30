import { redirect } from 'next/navigation';
import { PageHeader, Pill } from '@/components/ui';
import SeatButtons from '@/components/SeatButtons';
import FeeVisibilityPolicyForm from '@/components/FeeVisibilityPolicyForm';
import { getSession, can } from '@/lib/session';
import { seatUsage, getTenant } from '@/lib/queries';
import { isEnterprisePlan } from '@/lib/acl-catalog';

export default async function BillingPage() {
  const s = await getSession();
  if (!can.seeBilling(s)) redirect('/today');
  const [seats, t] = await Promise.all([seatUsage(s), getTenant(s)]);
  const canEditFeePolicy = s.role === 'owner' || (s.permissions.has('team:billing.manage') && s.permissions.has('team:acl.manage'));
  const enterprise = isEnterprisePlan(t.plan);
  const planLabel = enterprise
    ? 'Enterprise, Captive & SIG'
    : String(t.plan || '').toLowerCase() === 'solo'
    ? 'Solo'
    : 'Multi-Inspector / Professional';

  const rows: [string, string, string, string][] = [
    [
      'Owners',
      enterprise
        ? 'Maximum two. Can inspect & manage billing. Included free with Enterprise.'
        : 'Maximum two. Can inspect.',
      enterprise ? `${seats.by.owner ?? 0} / 2` : String(seats.by.owner ?? 0),
      enterprise ? 'Free (2 included)' : 'Paid seat',
    ],
    ['Admins', 'Console only. No app access.', String(seats.by.admin ?? 0), 'Free'],
    ['Viewers', 'Read-only console access.', String(seats.by.viewer ?? 0), 'Free'],
    ['Supervisors', 'Inspect and oversee a crew.', String(seats.by.supervisor ?? 0), 'Paid seat'],
    ['Consultants', 'Inspect assigned Members.', String(seats.by.consultant ?? 0), 'Paid seat'],
    ['Underwriting', 'Captive / underwriting analytics & reports.', String(seats.by.underwriting ?? 0), 'Paid seat'],
  ];
  return (
    <>
      <PageHeader title="Billing & seats" subtitle="You pay per person who can run an inspection" />
      <div className="content" style={{ maxWidth: 1000 }}>
        {!can.spendMoney(s) && <div className="banner dashed">Read only. Only an Owner can buy or remove seats, change the plan or see payment details.</div>}
        {!t.payment_provider && <div className="banner warn">Payment provider not connected. Seat changes are recorded and appear on the next invoice once a provider is chosen.</div>}
        <div className="frame strong">
          <div className="panel-head">
            <h2>Seats</h2>
            <Pill kind={enterprise ? 'verified' : 'line'}>{planLabel}</Pill>
          </div>
          {rows.map(([role, rule, n, cost]) => (
            <div key={role} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 90px 145px', gap: 12, alignItems: 'center', padding: '12px 18px', borderTop: '1px solid var(--div2)', fontSize: 13 }}>
              <span><span style={{ fontWeight: 500 }}>{role}</span><span className="sub">{rule}</span></span>
              <span className="num" style={{ fontSize: 18 }}>{n}</span>
              <span className="kicker" style={{ color: cost.startsWith('Free') ? 'var(--ok)' : 'var(--ink)', textAlign: 'right' }}>{cost}</span>
            </div>
          ))}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 90px 145px', gap: 12, alignItems: 'center', padding: '13px 18px', borderTop: '1px solid var(--ink)', fontSize: 13, fontWeight: 600 }}>
            <span>Paid seats in use</span>
            <span className="num" style={{ fontSize: 18 }}>{seats.paid} / {seats.purchased}</span>
            <span style={{ textAlign: 'right' }}>{seats.free > 0 ? seats.free + ' free' : 'None free'}</span>
          </div>
        </div>
        {can.spendMoney(s) && <SeatButtons free={seats.free} />}
        <FeeVisibilityPolicyForm initialMode={t.fee_visibility_mode || 'acl_per_user'} canEdit={canEditFeePolicy} />
      </div>
    </>
  );
}
