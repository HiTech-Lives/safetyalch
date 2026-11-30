'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export default function FeeVisibilityPolicyForm({
  initialMode,
  canEdit,
}: {
  initialMode: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<'acl_per_user' | 'hours_only_non_owners'>(
    initialMode === 'hours_only_non_owners' ? 'hours_only_non_owners' : 'acl_per_user'
  );
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function save(nextMode: 'acl_per_user' | 'hours_only_non_owners') {
    setMode(nextMode);
    setBusy(true);
    setMsg('');
    const res = await fetch('/api/billing/policy', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ feeVisibilityMode: nextMode }),
    });
    const data = await res.json();
    setBusy(false);
    setMsg(res.ok ? data.message : data.error);
    if (res.ok) router.refresh();
  }

  return (
    <div className="frame strong" style={{ marginTop: 18 }}>
      <div className="panel-head">
        <div>
          <h2>Consultant Fee vs. Hours-Only Visibility Policy</h2>
          <div className="sub">
            Hide client dollar fees, hourly billing rates, and program dollar budgets from field consultants
          </div>
        </div>
        <Link href="/team" className="btn btn-sm">
          Per-User ACL Overrides (team:fees.view) →
        </Link>
      </div>
      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
          <label
            className="frame"
            style={{
              padding: 14,
              cursor: canEdit ? 'pointer' : 'default',
              borderColor: mode === 'acl_per_user' ? 'var(--acc)' : 'var(--div)',
              background: mode === 'acl_per_user' ? 'var(--a1)' : '#fff',
              display: 'flex',
              gap: 10,
              alignItems: 'flex-start',
            }}
          >
            <input
              type="radio"
              name="feeMode"
              disabled={!canEdit || busy}
              checked={mode === 'acl_per_user'}
              onChange={() => save('acl_per_user')}
              style={{ marginTop: 3 }}
            />
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>Per-User ACL Controlled (Recommended)</div>
              <div className="sub" style={{ marginTop: 4 }}>
                Owners &amp; Team Admins see dollar fees by default; Consultants, Supervisors &amp; Underwriters see{' '}
                <strong>Budgeted &amp; Logged Hours only</strong> unless explicitly granted <code>team:fees.view</code> in{' '}
                <strong>/team</strong>.
              </div>
            </div>
          </label>

          <label
            className="frame"
            style={{
              padding: 14,
              cursor: canEdit ? 'pointer' : 'default',
              borderColor: mode === 'hours_only_non_owners' ? 'var(--acc)' : 'var(--div)',
              background: mode === 'hours_only_non_owners' ? 'var(--a1)' : '#fff',
              display: 'flex',
              gap: 10,
              alignItems: 'flex-start',
            }}
          >
            <input
              type="radio"
              name="feeMode"
              disabled={!canEdit || busy}
              checked={mode === 'hours_only_non_owners'}
              onChange={() => save('hours_only_non_owners')}
              style={{ marginTop: 3 }}
            />
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>Strict Owner-Only Financials</div>
              <div className="sub" style={{ marginTop: 4 }}>
                Only Workspace Owners see dollar amounts. All other roles (including Admins, Supervisors, and
                Consultants) see <strong>Hours only</strong> across Work Queue, Engagements, Field Jobs, and Reports.
              </div>
            </div>
          </label>
        </div>

        <div style={{ fontSize: 12, color: 'var(--n6)' }}>
          You can also override individual Engagements to <strong>Hours Only</strong> on the{' '}
          <Link href="/engagements" style={{ fontWeight: 600 }}>
            Engagements
          </Link>{' '}
          page. {msg && <strong style={{ color: 'var(--ok)', marginLeft: 8 }}>{msg}</strong>}
        </div>
      </div>
    </div>
  );
}
