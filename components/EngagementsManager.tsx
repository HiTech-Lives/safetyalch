'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { escapePrintHtml, printHtmlDocument } from '@/lib/print-pdf';

type ViewTab = 'status' | 'by_policyholder' | 'by_source' | 'by_referral' | 'end_of_year' | 'audits';

export default function EngagementsManager({
  engagements,
  sources,
  referrals,
  members,
  canViewFees,
  canManageBilling = false,
}: {
  engagements: any[];
  sources: any[];
  referrals: any[];
  members: any[];
  canViewFees: boolean;
  canManageBilling?: boolean;
}) {
  const router = useRouter();
  const [view, setView] = useState<ViewTab>('status');
  const [selectedEng, setSelectedEng] = useState<any | null>(engagements[0] || null);
  const [newEngModal, setNewEngModal] = useState(false);
  const [logModalEng, setLogModalEng] = useState<any | null>(null);
  const [activityNote, setActivityNote] = useState('');

  // New Engagement fields
  const [title, setTitle] = useState('');
  const [sourceId, setSourceId] = useState(sources[0]?.id || '');
  const [referralId, setReferralId] = useState(referrals[0]?.id || '');
  const [memberId, setMemberId] = useState(members[0]?.id || '');
  const [billingModel, setBillingModel] = useState<'drawdown' | 'fixed_deliverable' | 'hourly'>('drawdown');
  const [annualBudget, setAnnualBudget] = useState('90000');
  const [annualHoursBudget, setAnnualHoursBudget] = useState('480');
  const [displayMode, setDisplayMode] = useState<'inherit' | 'fees_and_hours' | 'hours_only'>('inherit');
  const [deliverablesTotal, setDeliverablesTotal] = useState('24');

  // Book of business rollups (Dollar rollups computed ONLY if canViewFees && at least one engagement reveals fees)
  const feeEngagements = engagements.filter(e => e.can_view_fees && e.annual_budget !== null);
  const showPortfolioFees = canViewFees && feeEngagements.length > 0;
  const totalInForce = feeEngagements.reduce((s, e) => s + Number(e.annual_budget || 0), 0);
  const totalBilled = feeEngagements.reduce((s, e) => s + Number(e.billed_amount || 0), 0);
  const totalHoursBudget = engagements.reduce((s, e) => s + Number(e.annual_hours_budget || 0), 0);
  const totalHoursLogged = engagements.reduce((s, e) => s + Number(e.logged_hours || 0), 0);
  const totalDeliv = engagements.reduce((s, e) => s + Number(e.deliverables_total), 0);
  const doneDeliv = engagements.reduce((s, e) => s + Number(e.deliverables_done), 0);
  const delivPct = totalDeliv > 0 ? Math.round((doneDeliv / totalDeliv) * 100) : 0;
  const unbilledTotal = feeEngagements.reduce((s, e) => s + Number(e.unbilled_delivered_amount || 0), 0);
  const unbilledHoursTotal = engagements.reduce((s, e) => s + Number(e.unbilled_delivered_hours || 0), 0);
  const unbilledPct = showPortfolioFees && totalInForce > 0
    ? Math.round((unbilledTotal / totalInForce) * 100)
    : totalHoursBudget > 0
    ? Math.round((totalHoursLogged / totalHoursBudget) * 100)
    : 0;
  const behindCount = engagements.filter(e => e.status === 'behind').length;
  const quietCount = engagements.filter(e => e.status === 'gone_quiet').length;

  function exportCSV() {
    const headers = showPortfolioFees
      ? [
          'Engagement ID',
          'Program Title',
          'Source',
          'Source Type',
          'Referral / Program Manager',
          'Policyholder',
          'Billing Model',
          'Annual Hours Budget',
          'Logged Hours',
          'Annual Budget ($)',
          'Spent To Date ($)',
          'Planned ($)',
          'Billed ($)',
          'Deliverables Done/Total',
          'Status',
        ]
      : [
          'Engagement ID',
          'Program Title',
          'Source',
          'Source Type',
          'Referral / Program Manager',
          'Policyholder',
          'Billing Model',
          'Annual Hours Budget',
          'Logged Hours',
          'Planned Job Hours',
          'Deliverables Done/Total',
          'Status',
        ];
    const rows = engagements.map(e => {
      const base = [
        e.id,
        e.title || '',
        e.source_name || 'Direct',
        e.source_type || 'commercial',
        e.referral_name || '',
        e.member_name || '',
        e.billing_model,
        Number(e.annual_hours_budget || 0).toFixed(1),
        Number(e.logged_hours || 0).toFixed(1),
      ];
      if (showPortfolioFees) {
        base.push(
          e.annual_budget !== null ? Number(e.annual_budget).toFixed(2) : 'HOURS ONLY',
          e.spent_to_date !== null ? Number(e.spent_to_date).toFixed(2) : 'HOURS ONLY',
          e.planned_amount !== null ? Number(e.planned_amount).toFixed(2) : 'HOURS ONLY',
          e.billed_amount !== null ? Number(e.billed_amount).toFixed(2) : 'HOURS ONLY'
        );
      } else {
        base.push(Number(e.planned_hours || 0).toFixed(1));
      }
      base.push(`${e.deliverables_done}/${e.deliverables_total}`, e.status);
      return base.map(v => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`);
    });
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `safety-alchemist-engagements-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  function handlePrintEngagementsPdf() {
    const sorted = engagements.slice().sort((a, b) => {
      if (view === 'by_policyholder') return (a.member_name || '').localeCompare(b.member_name || '');
      if (view === 'by_source') return (a.source_name || '').localeCompare(b.source_name || '');
      if (view === 'by_referral') return (a.referral_name || '').localeCompare(b.referral_name || '');
      if (view === 'end_of_year') return (a.end_date || '').localeCompare(b.end_date || '');
      return 0;
    });

    const kpisHtml = `
      <div class="pdf-kpis">
        <div class="pdf-kpi"><div class="pdf-kicker">${showPortfolioFees ? 'In Force' : 'Annual Hours Budget'}</div><div class="pdf-kpi-val">${
          showPortfolioFees
            ? `$${totalInForce.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
            : `${totalHoursBudget.toFixed(1)} hrs`
        }</div><div class="pdf-kpi-sub">${engagements.length} active programs</div></div>
        <div class="pdf-kpi"><div class="pdf-kicker">Deliverables Completed</div><div class="pdf-kpi-val">${delivPct}%</div><div class="pdf-kpi-sub">${doneDeliv} of ${totalDeliv} visits delivered</div></div>
        <div class="pdf-kpi"><div class="pdf-kicker">${showPortfolioFees ? 'Delivered, Unbilled' : 'Hours Utilization'}</div><div class="pdf-kpi-val">${unbilledPct}%</div><div class="pdf-kpi-sub">${
          showPortfolioFees
            ? `$${unbilledTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} ready to invoice`
            : `${totalHoursLogged.toFixed(1)} logged hrs`
        }</div></div>
        <div class="pdf-kpi"><div class="pdf-kicker">${showPortfolioFees ? 'Billed' : 'Logged Field Hours'}</div><div class="pdf-kpi-val">${
          showPortfolioFees
            ? `$${totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
            : `${totalHoursLogged.toFixed(1)} hrs`
        }</div></div>
        <div class="pdf-kpi"><div class="pdf-kicker">Behind / Gone Quiet</div><div class="pdf-kpi-val">${behindCount} / ${quietCount}</div></div>
      </div>`;

    const tableRowsHtml = sorted
      .map(eng => `<tr>
        <td><strong>${escapePrintHtml(eng.title)}</strong><br /><span class="mono" style="font-size:8.5px;color:#5C6863;">${escapePrintHtml(eng.start_date)} → ${escapePrintHtml(eng.end_date)}</span></td>
        <td>${escapePrintHtml(eng.source_name || 'Direct Commercial')}${eng.referral_name ? `<br /><span style="font-size:8.5px;color:#5C6863;">via ${escapePrintHtml(eng.referral_name)}</span>` : ''}${eng.member_name ? `<br /><span style="font-size:8.5px;color:#5C6863;">${escapePrintHtml(eng.member_name)}</span>` : ''}</td>
        <td class="mono">${escapePrintHtml(eng.billing_model)}</td>
        <td class="mono">${eng.deliverables_done} / ${eng.deliverables_total}</td>
        <td class="mono">${
          eng.can_view_fees && eng.annual_budget !== null
            ? `$${Number(eng.annual_budget).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
            : `${Number(eng.annual_hours_budget || 0).toFixed(1)} hrs`
        }</td>
        <td class="mono">${
          eng.can_view_fees && eng.spent_to_date !== null
            ? `Spent $${Number(eng.spent_to_date).toLocaleString('en-US', { minimumFractionDigits: 2 })}<br />Billed $${Number(eng.billed_amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
            : `Logged ${Number(eng.logged_hours || 0).toFixed(1)}h<br />Planned ${Number(eng.planned_hours || 0).toFixed(1)}h`
        }</td>
        <td class="mono">${escapePrintHtml(String(eng.status || '').replace('_', ' ').toUpperCase())}</td>
      </tr>`)
      .join('');

    printHtmlDocument({
      title: 'Engagements & Program Draw-Down Report',
      filename: `Engagements-Report-${new Date().toISOString().slice(0, 10)}`,
      orientation: 'landscape',
      htmlBody: `
        <header class="pdf-header">
          <div>
            <div class="pdf-kicker">Loss Control Operating System</div>
            <h1 class="pdf-title">Engagements &amp; Program Draw-Down Summary</h1>
          </div>
          <div class="pdf-meta">
            <span class="pdf-badge">${showPortfolioFees ? 'Fees & Budgets' : 'Hours-Only Mode'}</span><br />
            View: ${escapePrintHtml(view.replace(/_/g, ' ').toUpperCase())}<br />
            Programs: ${sorted.length}
          </div>
        </header>
        ${kpisHtml}
        <section class="pdf-section">
          <h2>Active Programs (${sorted.length})</h2>
          <table>
            <thead>
              <tr>
                <th>Program / Term</th>
                <th>Source / Broker / Policyholder</th>
                <th>Model</th>
                <th>Deliverables</th>
                <th>${showPortfolioFees ? 'Annual Budget' : 'Budgeted Hours'}</th>
                <th>${showPortfolioFees ? 'Spent / Billed' : 'Logged / Planned'}</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>${tableRowsHtml}</tbody>
          </table>
        </section>
      `,
    });
  }

  async function handleCreateEngagement(e: React.FormEvent) {
    e.preventDefault();
    await fetch('/api/engagements', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'create_engagement',
        title,
        source_id: sourceId,
        referral_source_id: referralId,
        member_id: memberId,
        billing_model: billingModel,
        annual_budget: canViewFees ? Number(annualBudget) : Number(annualHoursBudget) * 185,
        annual_hours_budget: Number(annualHoursBudget),
        display_mode: displayMode,
        deliverables_total: Number(deliverablesTotal),
      }),
    });
    setNewEngModal(false);
    router.refresh();
  }

  async function updateEngagementDisplayMode(id: string, nextMode: string) {
    await fetch('/api/engagements', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'update_display_mode', id, display_mode: nextMode }),
    });
    router.refresh();
  }

  async function handleLogActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!logModalEng) return;
    await fetch('/api/engagements', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'log_activity',
        id: logModalEng.id,
        note: activityNote,
      }),
    });
    setLogModalEng(null);
    setActivityNote('');
    router.refresh();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Book-of-Business KPIs */}
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
        <div className="kpi">
          <div className="kicker">{showPortfolioFees ? 'In Force' : 'Annual Hours Budget'}</div>
          <div className="kpi-num mono" style={{ fontSize: 22 }}>
            {showPortfolioFees
              ? `$${totalInForce.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
              : `${totalHoursBudget.toLocaleString('en-US', { maximumFractionDigits: 1 })} hrs`}
          </div>
          <div className="kpi-sub">{engagements.length} active programs</div>
        </div>
        <div className="kpi">
          <div className="kicker">Deliverables Completed</div>
          <div className="kpi-num">{delivPct}%</div>
          <div className="kpi-sub">
            {doneDeliv} of {totalDeliv} visits delivered
          </div>
        </div>
        <div className="kpi">
          <div className="kicker">{showPortfolioFees ? 'Delivered, Unbilled' : 'Hours Utilization'}</div>
          <div className="kpi-num" style={{ color: 'var(--warn)' }}>
            {unbilledPct}%
          </div>
          <div className="kpi-sub">
            {showPortfolioFees
              ? `$${unbilledTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} ready to invoice`
              : `${totalHoursLogged.toFixed(1)} logged · ${unbilledHoursTotal.toFixed(1)}h delivered`}
          </div>
        </div>
        <div className="kpi">
          <div className="kicker">{showPortfolioFees ? 'Billed' : 'Logged Field Hours'}</div>
          <div className="kpi-num mono" style={{ fontSize: 22, color: 'var(--ok)' }}>
            {showPortfolioFees
              ? `$${totalBilled.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
              : `${totalHoursLogged.toFixed(1)} hrs`}
          </div>
          <div className="kpi-sub">{showPortfolioFees ? 'Invoiced to carriers & captives' : 'Approved & submitted timesheets'}</div>
        </div>
        <div className="kpi">
          <div className="kicker">Behind / Gone Quiet</div>
          <div className="kpi-num" style={{ color: 'var(--danger)' }}>
            {behindCount} / {quietCount}
          </div>
          <div className="kpi-sub">Needs outreach or scheduling</div>
        </div>
      </div>

      {/* Featured Program Draw-Down Card */}
      {selectedEng && (
        <div className="card" style={{ border: '2px solid var(--ink)' }}>
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div className="kicker">
                {selectedEng.source_name || 'Direct'} {selectedEng.referral_name ? `→ ${selectedEng.referral_name}` : ''} ·{' '}
                {selectedEng.billing_model.toUpperCase()} PROGRAM
              </div>
              <span className="card-title" style={{ fontSize: 18 }}>
                {selectedEng.title}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {canManageBilling && canViewFees && (
                <select
                  className="select"
                  value={selectedEng.display_mode || 'inherit'}
                  onChange={e => updateEngagementDisplayMode(selectedEng.id, e.target.value)}
                  style={{ height: 30, fontSize: 11.5, width: 'auto' }}
                  title="Engagement Fee Visibility Override"
                >
                  <option value="inherit">Visibility: Workspace Policy</option>
                  <option value="fees_and_hours">Visibility: Show Fees &amp; Hours</option>
                  <option value="hours_only">Visibility: Hours Only</option>
                </select>
              )}
              <button type="button" className="btn btn-sm" onClick={() => setLogModalEng(selectedEng)}>
                Log activity
              </button>
              <span className={'chip ' + (selectedEng.status === 'on_pace' ? 'ok' : 'warn')}>
                {selectedEng.status.replace('_', ' ').toUpperCase()}
              </span>
            </div>
          </div>

          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {(() => {
              const showEngFees = selectedEng.can_view_fees && selectedEng.annual_budget !== null;
              if (showEngFees) {
                const budget = Number(selectedEng.annual_budget || 90000);
                const spent = Number(selectedEng.spent_to_date || 0);
                const planned = Number(selectedEng.planned_amount || 0);
                const left = Math.max(0, budget - spent - planned);
                const spentPct = budget > 0 ? Math.round((spent / budget) * 100) : 0;
                const plannedPct = budget > 0 ? Math.round((planned / budget) * 100) : 0;
                return (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                      <div style={{ padding: 12, background: 'var(--bg-soft)', border: '1px solid var(--line)' }}>
                        <div className="kicker">Annual Budget ({Number(selectedEng.annual_hours_budget || 0).toFixed(0)}h)</div>
                        <div className="mono" style={{ fontSize: 20, fontWeight: 700 }}>
                          ${budget.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                      <div style={{ padding: 12, background: 'var(--bg-soft)', border: '1px solid var(--line)' }}>
                        <div className="kicker">Spent To Date ({Number(selectedEng.logged_hours || 0).toFixed(1)}h logged)</div>
                        <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--ok)' }}>
                          ${spent.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                      <div style={{ padding: 12, background: 'var(--bg-soft)', border: '1px solid var(--line)' }}>
                        <div className="kicker">Planned</div>
                        <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--warn)' }}>
                          ${planned.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                      <div style={{ padding: 12, background: 'var(--bg-soft)', border: '1px solid var(--line)' }}>
                        <div className="kicker">Projected Left</div>
                        <div className="mono" style={{ fontSize: 20, fontWeight: 700 }}>
                          ${left.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }} className="mono">
                        <span>
                          Spent {spentPct}% · Planned {plannedPct}% · Projected Left {Math.max(0, 100 - spentPct - plannedPct)}%
                        </span>
                        <span>Term: {selectedEng.start_date} → {selectedEng.end_date}</span>
                      </div>
                      <div style={{ height: 12, background: 'var(--line)', display: 'flex', overflow: 'hidden', borderRadius: 2 }}>
                        <div style={{ width: `${Math.min(100, spentPct)}%`, background: 'var(--ok)' }} title="Spent to date" />
                        <div style={{ width: `${Math.min(100 - spentPct, plannedPct)}%`, background: 'var(--warn)' }} title="Planned" />
                      </div>
                    </div>
                  </>
                );
              }

              const hrsBudget = Number(selectedEng.annual_hours_budget || 100);
              const hrsLogged = Number(selectedEng.logged_hours || 0);
              const hrsPlanned = Number(selectedEng.planned_hours || 0);
              const hrsLeft = Math.max(0, hrsBudget - hrsLogged);
              const loggedPct = hrsBudget > 0 ? Math.round((hrsLogged / hrsBudget) * 100) : 0;
              const plannedPct = hrsBudget > 0 ? Math.round((Math.max(0, hrsPlanned - hrsLogged) / hrsBudget) * 100) : 0;

              return (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                    <div style={{ padding: 12, background: 'var(--bg-soft)', border: '1px solid var(--line)' }}>
                      <div className="kicker">Annual Hours Budget</div>
                      <div className="mono" style={{ fontSize: 20, fontWeight: 700 }}>
                        {hrsBudget.toFixed(1)} hrs
                      </div>
                    </div>
                    <div style={{ padding: 12, background: 'var(--bg-soft)', border: '1px solid var(--line)' }}>
                      <div className="kicker">Logged Field Hours</div>
                      <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--ok)' }}>
                        {hrsLogged.toFixed(1)} hrs
                      </div>
                    </div>
                    <div style={{ padding: 12, background: 'var(--bg-soft)', border: '1px solid var(--line)' }}>
                      <div className="kicker">Assigned Job Hours</div>
                      <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--warn)' }}>
                        {hrsPlanned.toFixed(1)} hrs
                      </div>
                    </div>
                    <div style={{ padding: 12, background: 'var(--bg-soft)', border: '1px solid var(--line)' }}>
                      <div className="kicker">Hours Remaining</div>
                      <div className="mono" style={{ fontSize: 20, fontWeight: 700 }}>
                        {hrsLeft.toFixed(1)} hrs
                      </div>
                    </div>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }} className="mono">
                      <span>
                        Logged {loggedPct}% · Scheduled Remaining {plannedPct}% · Hours-Only Mode Active
                      </span>
                      <span>Term: {selectedEng.start_date} → {selectedEng.end_date}</span>
                    </div>
                    <div style={{ height: 12, background: 'var(--line)', display: 'flex', overflow: 'hidden', borderRadius: 2 }}>
                      <div style={{ width: `${Math.min(100, loggedPct)}%`, background: 'var(--ok)' }} title="Logged hours" />
                      <div style={{ width: `${Math.min(100 - loggedPct, plannedPct)}%`, background: 'var(--warn)' }} title="Planned hours" />
                    </div>
                  </div>
                </>
              );
            })()}

            {selectedEng.service_lines?.length > 0 && (
              <div>
                <div className="kicker" style={{ marginBottom: 8 }}>
                  Program Service Plan &amp; Draw-Down Breakdown
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Service / Work Type</th>
                        <th>Done / Planned</th>
                        <th>Budgeted Hours</th>
                        {selectedEng.can_view_fees && <th>Each</th>}
                        {selectedEng.can_view_fees && <th>Planned ($)</th>}
                        {selectedEng.can_view_fees && <th>Spent ($)</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {selectedEng.service_lines.map((line: any) => (
                        <tr key={line.id}>
                          <td style={{ fontWeight: 600 }}>{line.service_name}</td>
                          <td className="mono">
                            {line.done_count ?? 0} / {line.planned_count ?? 0}{' '}
                            {line.unit_type === 'hourly' ? 'hrs' : line.unit_type === 'fixed_fee' ? 'visits' : ''}
                          </td>
                          <td className="mono">{Number(line.budgeted_hours || 0).toFixed(1)} hrs</td>
                          {selectedEng.can_view_fees && (
                            <td className="mono">
                              {line.rate_each
                                ? `$${Number(line.rate_each).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
                                : '—'}
                            </td>
                          )}
                          {selectedEng.can_view_fees && (
                            <td className="mono">
                              {line.planned_total !== null
                                ? `$${Number(line.planned_total).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
                                : '—'}
                            </td>
                          )}
                          {selectedEng.can_view_fees && (
                            <td className="mono" style={{ fontWeight: 600 }}>
                              {line.spent_total !== null
                                ? `$${Number(line.spent_total).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
                                : '—'}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Multi-View Engagements Directory */}
      <div className="card">
        <div className="card-head no-print" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(
              [
                ['status', 'Status'],
                ['by_policyholder', 'By policyholder'],
                ['by_source', 'By source (Carrier / Captive)'],
                ['by_referral', 'By referral source (Broker)'],
                ['end_of_year', 'End of year'],
                ['audits', 'Audits and meetings'],
              ] as [ViewTab, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={'btn btn-sm ' + (view === k ? 'btn-primary' : '')}
                onClick={() => setView(k)}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={exportCSV}>
              Export CSV
            </button>
            <button type="button" className="btn btn-sm" onClick={handlePrintEngagementsPdf}>
              Export PDF
            </button>
            {canManageBilling && (
              <button type="button" className="btn btn-sm btn-acc" onClick={() => setNewEngModal(true)}>
                + New engagement
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Program / Engagement</th>
                <th>3-Tier Chain (Source → Broker → Policyholder)</th>
                <th>Model</th>
                <th>Deliverables</th>
                <th>{showPortfolioFees ? 'Annual Budget' : 'Budgeted Hours'}</th>
                <th>{showPortfolioFees ? 'Spent / Billed' : 'Logged / Planned Hrs'}</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {engagements
                .slice()
                .sort((a, b) => {
                  if (view === 'by_policyholder') return (a.member_name || '').localeCompare(b.member_name || '');
                  if (view === 'by_source') return (a.source_name || '').localeCompare(b.source_name || '');
                  if (view === 'by_referral') return (a.referral_name || '').localeCompare(b.referral_name || '');
                  if (view === 'end_of_year') return (a.end_date || '').localeCompare(b.end_date || '');
                  return 0;
                })
                .map(eng => (
                  <tr
                    key={eng.id}
                    style={{
                      background: selectedEng?.id === eng.id ? 'var(--bg-soft)' : undefined,
                      cursor: 'pointer',
                    }}
                    onClick={() => setSelectedEng(eng)}
                  >
                    <td>
                      <div style={{ fontWeight: 700 }}>{eng.title}</div>
                      <div className="mono muted" style={{ fontSize: 11 }}>
                        Term: {eng.start_date} → {eng.end_date}
                      </div>
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      <div>
                        <strong>{eng.source_name || 'Direct Commercial'}</strong>{' '}
                        <span className="chip" style={{ fontSize: 10 }}>
                          {eng.source_type || 'commercial'}
                        </span>
                      </div>
                      {eng.referral_name && <div className="muted">Broker / PM: {eng.referral_name}</div>}
                      {eng.member_name && (
                        <div className="muted">
                          Policyholder:{' '}
                          <Link href={`/members/${eng.member_id}`} onClick={ev => ev.stopPropagation()}>
                            {eng.member_name}
                          </Link>
                        </div>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 11.5 }}>
                      {eng.billing_model}
                    </td>
                    <td className="mono">
                      {eng.deliverables_done} / {eng.deliverables_total}
                    </td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {eng.can_view_fees && eng.annual_budget !== null ? (
                        <>
                          <div>${Number(eng.annual_budget).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                          <div className="muted" style={{ fontSize: 11, fontWeight: 400 }}>
                            {Number(eng.annual_hours_budget || 0).toFixed(1)} hrs
                          </div>
                        </>
                      ) : (
                        `${Number(eng.annual_hours_budget || 0).toFixed(1)} hrs`
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {eng.can_view_fees && eng.spent_to_date !== null ? (
                        <>
                          <div>Spent: ${Number(eng.spent_to_date).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                          <div className="muted">Billed: ${Number(eng.billed_amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                        </>
                      ) : (
                        <>
                          <div>Logged: {Number(eng.logged_hours || 0).toFixed(1)} hrs</div>
                          <div className="muted">Planned: {Number(eng.planned_hours || 0).toFixed(1)} hrs</div>
                        </>
                      )}
                    </td>
                    <td>
                      <span
                        className={
                          'chip ' +
                          (eng.status === 'on_pace' ? 'ok' : eng.status === 'behind' || eng.status === 'gone_quiet' ? 'danger' : '')
                        }
                      >
                        {eng.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={ev => {
                          ev.stopPropagation();
                          setSelectedEng(eng);
                        }}
                      >
                        {eng.can_view_fees ? 'Budget Plan →' : 'Hours Plan →'}
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* New Engagement Drawer */}
      {newEngModal && (
        <div className="scrim" onClick={() => setNewEngModal(false)}>
          <div className="drawer" onClick={e => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <div className="kicker">Book of Business</div>
                <div style={{ font: '700 20px var(--fh)', textTransform: 'uppercase' }}>New Loss Control Engagement</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setNewEngModal(false)}>
                Close ✕
              </button>
            </div>
            <form onSubmit={handleCreateEngagement} className="drawer-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <label>Program / Engagement Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  placeholder="e.g. Golden State Contractors Captive · FY27 Draw-Down Program"
                />
              </div>
              <div className="field">
                <label>Source (Carrier / Captive / Commercial)</label>
                <select value={sourceId} onChange={e => setSourceId(e.target.value)}>
                  {sources.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.source_type})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Referral Source / Program Manager (Optional)</label>
                <select value={referralId} onChange={e => setReferralId(e.target.value)}>
                  <option value="">— Direct / No Broker —</option>
                  {referrals.map(r => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.contact_name})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Primary Policyholder / Member</label>
                <select value={memberId} onChange={e => setMemberId(e.target.value)}>
                  {members.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.city})
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="field">
                  <label>Billing Model</label>
                  <select value={billingModel} onChange={e => setBillingModel(e.target.value as any)}>
                    <option value="drawdown">Annual Draw-Down</option>
                    <option value="fixed_deliverable">Fixed Deliverable</option>
                    <option value="hourly">Hourly T&amp;M</option>
                  </select>
                </div>
                <div className="field">
                  <label>Display Policy</label>
                  <select value={displayMode} onChange={e => setDisplayMode(e.target.value as any)}>
                    <option value="inherit">Follow Workspace Policy</option>
                    <option value="fees_and_hours">Fees &amp; Hours (Authorized)</option>
                    <option value="hours_only">Hours Only (Hide Fees Everywhere)</option>
                  </select>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: canViewFees ? '1fr 1fr 1fr' : '1fr 1fr', gap: 10 }}>
                {canViewFees && (
                  <div className="field">
                    <label>Annual Budget ($)</label>
                    <input type="number" value={annualBudget} onChange={e => setAnnualBudget(e.target.value)} className="mono" />
                  </div>
                )}
                <div className="field">
                  <label>Annual Hours Budget</label>
                  <input type="number" value={annualHoursBudget} onChange={e => setAnnualHoursBudget(e.target.value)} className="mono" />
                </div>
                <div className="field">
                  <label>Planned Deliverables</label>
                  <input type="number" value={deliverablesTotal} onChange={e => setDeliverablesTotal(e.target.value)} className="mono" />
                </div>
              </div>
              <button type="submit" className="btn btn-acc">
                Create Engagement &amp; Service Plan
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Log Activity Modal */}
      {logModalEng && (
        <div className="scrim" onClick={() => setLogModalEng(null)}>
          <div className="drawer" onClick={e => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <div className="kicker">Engagement Touchpoint</div>
                <div style={{ font: '700 20px var(--fh)', textTransform: 'uppercase' }}>Log Program Activity</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setLogModalEng(null)}>
                Close ✕
              </button>
            </div>
            <form onSubmit={handleLogActivity} className="drawer-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontWeight: 600 }}>{logModalEng.title}</div>
              <div className="field">
                <label>Stewardship / Audit / Outreach Note</label>
                <textarea
                  rows={4}
                  required
                  value={activityNote}
                  onChange={e => setActivityNote(e.target.value)}
                  placeholder="e.g. Conducted quarterly captive stewardship call with Megan Holt at Westline Risk Partners..."
                />
              </div>
              <button type="submit" className="btn btn-acc">
                Save Activity &amp; Mark On Pace
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
