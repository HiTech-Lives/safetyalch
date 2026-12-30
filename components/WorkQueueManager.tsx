'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

const STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  received: { label: 'Received', tone: 'warn' },
  scheduled: { label: 'Scheduled', tone: '' },
  visit_done: { label: 'Visit done, writing', tone: 'warn' },
  client_submitted: { label: 'Client submitted', tone: 'warn' },
  in_qc: { label: 'In QC', tone: 'warn' },
  sent_back: { label: 'Sent back · fix needed', tone: 'danger' },
  delivered: { label: 'Delivered', tone: 'ok' },
};

const NEXT_STATUS: Record<string, { next: string; btn: string }> = {
  received: { next: 'scheduled', btn: 'Mark Scheduled' },
  scheduled: { next: 'visit_done', btn: 'Mark Visit Done' },
  visit_done: { next: 'in_qc', btn: 'Send to QC' },
  client_submitted: { next: 'in_qc', btn: 'Move to QC' },
  sent_back: { next: 'in_qc', btn: 'Resubmit to QC' },
};

const SAMPLE_CAPTIVE_EMAIL = `From: Megan Holt <mholt@westlinerisk.com>
Subject: Loss Control Request - GSC-WC-26-0412 - Cal Plains Roofing (Post-incident review)

Team,
Please schedule a Post-incident review for our captive member Cal Plains Roofing under the Golden State Contractors Captive, member risk control program.

Carrier Reference: GSC-WC-26-0412
Service: Post-incident review
Insured: Cal Plains Roofing
Requested By: Megan Holt, Westline Risk Partners
Site Address: 1420 Industrial Pkwy, West Sacramento, CA 95691
Site Contact: Jorge Medina
Phone: (916) 555-0148
Email: jmedina@calplainsroofing.com
Approved Fee: $1,850.00
Target Due Date: ${new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)}

Special Instructions:
Sub-crew experienced a near-miss ladder slip near the west loading dock parapet yesterday afternoon. Please inspect portable extension ladder tie-offs, 36-inch extension above the roof landing, and perimeter warning lines (29 CFR 1926.1053 / Cal/OSHA 8 CCR 1675).`;

export default function WorkQueueManager({
  jobs,
  engagements,
  sources,
  members,
  staff,
  canViewFees,
  canApproveQc = false,
}: {
  jobs: any[];
  engagements: any[];
  sources: any[];
  members: any[];
  staff: any[];
  canViewFees: boolean;
  canApproveQc?: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<'queue' | 'billing'>('queue');
  const [sourceTypeFilter, setSourceTypeFilter] = useState<string>('all');
  const [sourceIdFilter, setSourceIdFilter] = useState<string>('all');
  const [programFilter, setProgramFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('open');
  const [unbilledOnly, setUnbilledOnly] = useState<boolean>(false);

  // "New from email" modal state
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailStep, setEmailStep] = useState<'paste' | 'form'>('paste');
  const [rawEmail, setRawEmail] = useState('');
  const [readingEmail, setReadingEmail] = useState(false);
  const [aiModelBadge, setAiModelBadge] = useState('');

  // Extracted / Editable Job Fields
  const [title, setTitle] = useState('');
  const [carrierRef, setCarrierRef] = useState('');
  const [serviceType, setServiceType] = useState('Post-incident review');
  const [insuredName, setInsuredName] = useState('');
  const [requestedBy, setRequestedBy] = useState('');
  const [siteAddress, setSiteAddress] = useState('');
  const [siteContact, setSiteContact] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [engagementId, setEngagementId] = useState(engagements[0]?.id || '');
  const [memberId, setMemberId] = useState('');
  const [fee, setFee] = useState('1850');
  const [budgetedHours, setBudgetedHours] = useState('10');
  const [jobStatus, setJobStatus] = useState('scheduled');
  const [assignedTo, setAssignedTo] = useState(staff[0]?.id || '');
  const [receivedDate, setReceivedDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10));
  const [visitScheduledDate, setVisitScheduledDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [savingJob, setSavingJob] = useState(false);

  // Selected job detail drawer & QC Send Back modal
  const [selectedJob, setSelectedJob] = useState<any | null>(null);
  const [jobQcEvents, setJobQcEvents] = useState<any[]>([]);
  const [sendBackTarget, setSendBackTarget] = useState<any | null>(null);
  const [sendBackNote, setSendBackNote] = useState('');
  const [qcBusy, setQcBusy] = useState(false);

  // KPIs matching 00:02 of Safely Track video
  const receivedCount = jobs.filter(j => j.status === 'received').length;
  const scheduledCount = jobs.filter(j => j.status === 'scheduled').length;
  const visitDoneCount = jobs.filter(j => j.status === 'visit_done' || j.status === 'client_submitted').length;
  const inQcCount = jobs.filter(j => j.status === 'in_qc').length;
  const sentBackCount = jobs.filter(j => j.status === 'sent_back').length;
  const deliveredUnbilledCount = jobs.filter(j => j.status === 'delivered' && !j.billed).length;

  const filtered = jobs.filter(j => {
    if (tab === 'billing' && j.status !== 'delivered') return false;
    if (sourceTypeFilter !== 'all' && j.source_type !== sourceTypeFilter) return false;
    if (sourceIdFilter !== 'all' && j.source_id !== sourceIdFilter) return false;
    if (programFilter !== 'all' && j.engagement_id !== programFilter) return false;
    if (statusFilter === 'open' && j.status === 'delivered' && j.billed) return false;
    if (statusFilter !== 'open' && statusFilter !== 'all' && j.status !== statusFilter) return false;
    if (unbilledOnly && j.billed) return false;
    return true;
  });

  async function handleReadEmail() {
    if (!rawEmail.trim()) return;
    setReadingEmail(true);
    const res = await fetch('/api/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'parse_email', rawEmail }),
    });
    const data = await res.json();
    setReadingEmail(false);
    if (data.ok && data.parsed) {
      const p = data.parsed;
      setTitle(p.title || '');
      setCarrierRef(p.carrier_ref || '');
      setServiceType(p.service_type || 'Post-incident review');
      setInsuredName(p.insured_name || '');
      setRequestedBy(p.requested_by || '');
      setSiteAddress(p.site_address || '');
      setSiteContact(p.site_contact || '');
      setContactPhone(p.contact_phone || '');
      setContactEmail(p.contact_email || '');
      const parsedFee = Number(p.fee || 1850);
      setFee(String(parsedFee));
      setBudgetedHours(String(Math.round(Math.max(2, parsedFee / 185) * 10) / 10));
      setReceivedDate(p.received_date || new Date().toISOString().slice(0, 10));
      setDueDate(p.due_date || '');
      setVisitScheduledDate(p.visit_scheduled_date || new Date().toISOString().slice(0, 10));
      setNotes(p.notes || '');
      setAiModelBadge(p.model_used || 'aws_bedrock:qwen');

      // Match program & member automatically
      const matchedEng = engagements.find(e =>
        e.title.toLowerCase().includes((p.program_hint || '').toLowerCase().slice(0, 18))
      );
      if (matchedEng) setEngagementId(matchedEng.id);

      const matchedMem = members.find(m => m.name.toLowerCase() === (p.insured_name || '').toLowerCase());
      if (matchedMem) setMemberId(matchedMem.id);

      setEmailStep('form');
    }
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawEmail(String(reader.result || SAMPLE_CAPTIVE_EMAIL));
    };
    reader.readAsText(file);
  }

  async function handleSaveJob(e: React.FormEvent) {
    e.preventDefault();
    setSavingJob(true);
    await fetch('/api/work-queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'create_job',
        title,
        carrier_ref: carrierRef,
        service_type: serviceType,
        insured_name: insuredName,
        requested_by: requestedBy,
        site_address: siteAddress,
        site_contact: siteContact,
        contact_phone: contactPhone,
        contact_email: contactEmail,
        engagement_id: engagementId || null,
        member_id: memberId || null,
        fee: canViewFees ? Number(fee) : undefined,
        budgeted_hours: Number(budgetedHours || 10),
        status: jobStatus,
        assigned_to: assignedTo || null,
        received_date: receivedDate,
        due_date: dueDate,
        visit_scheduled_date: visitScheduledDate,
        notes,
        raw_email_text: rawEmail,
      }),
    });
    setSavingJob(false);
    setEmailModalOpen(false);
    router.refresh();
  }

  async function openJobDrawer(j: any) {
    setSelectedJob(j);
    setJobQcEvents([]);
    const res = await fetch('/api/work-queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'get_qc_events', id: j.id }),
    });
    if (res.ok) {
      const data = await res.json();
      setJobQcEvents(data.events || []);
    }
  }

  async function advanceStatus(id: string, status: string, note?: string) {
    setQcBusy(true);
    const res = await fetch('/api/work-queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'update_status', id, status, note }),
    });
    setQcBusy(false);
    if (res.ok) {
      if (sendBackTarget?.id === id) {
        setSendBackTarget(null);
        setSendBackNote('');
      }
      if (selectedJob?.id === id) {
        setSelectedJob((prev: any) => (prev ? { ...prev, status, qc_notes: note ?? prev.qc_notes } : prev));
        openJobDrawer({ ...selectedJob, status, qc_notes: note ?? selectedJob.qc_notes });
      }
      router.refresh();
    }
  }

  async function billJob(id: string) {
    await fetch('/api/work-queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'bill_job', id }),
    });
    router.refresh();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Pipeline KPIs matching 00:02 of Safely Track video */}
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
        <div className="kpi" style={{ cursor: 'pointer' }} onClick={() => setStatusFilter('received')}>
          <div className="kicker">1 · Received</div>
          <div className="kpi-num">{receivedCount}</div>
          <div className="kpi-sub">Needs scheduling / dispatch</div>
        </div>
        <div className="kpi" style={{ cursor: 'pointer' }} onClick={() => setStatusFilter('scheduled')}>
          <div className="kicker">2 · Scheduled</div>
          <div className="kpi-num">{scheduledCount}</div>
          <div className="kpi-sub">On inspector route</div>
        </div>
        <div className="kpi" style={{ cursor: 'pointer' }} onClick={() => setStatusFilter('visit_done')}>
          <div className="kicker">3 · Visit Done</div>
          <div className="kpi-num">{visitDoneCount}</div>
          <div className="kpi-sub">Writing report in truck / office</div>
        </div>
        <div className="kpi" style={{ cursor: 'pointer' }} onClick={() => setStatusFilter('in_qc')}>
          <div className="kicker">4 · In QC{sentBackCount > 0 ? ` (${sentBackCount} Sent Back)` : ''}</div>
          <div className="kpi-num" style={{ color: sentBackCount > 0 ? 'var(--bad)' : 'var(--warn)' }}>{inQcCount}</div>
          <div className="kpi-sub">
            {sentBackCount > 0 ? `${sentBackCount} returned for revisions` : 'Awaiting supervisor review'}
          </div>
        </div>
        <div
          className="kpi"
          style={{ cursor: 'pointer' }}
          onClick={() => {
            setStatusFilter('delivered');
            if (canViewFees) setUnbilledOnly(true);
          }}
        >
          <div className="kicker">{canViewFees ? '5 · Delivered, Not Billed' : '5 · Delivered Reports'}</div>
          <div className="kpi-num" style={{ color: 'var(--ok)' }}>
            {canViewFees ? deliveredUnbilledCount : jobs.filter(j => j.status === 'delivered').length}
          </div>
          <div className="kpi-sub">{canViewFees ? 'Ready for 1-click billing' : 'Completed & released to client'}</div>
        </div>
      </div>

      {/* Filter Bar & New from Email CTA */}
      <div className="card">
        <div className="card-head" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={'btn btn-sm ' + (tab === 'queue' ? 'btn-primary' : '')}
              onClick={() => setTab('queue')}
            >
              Queue ({jobs.length})
            </button>
            {canViewFees && (
              <button
                type="button"
                className={'btn btn-sm ' + (tab === 'billing' ? 'btn-primary' : '')}
                onClick={() => setTab('billing')}
              >
                Billing ({jobs.filter(j => j.status === 'delivered').length})
              </button>
            )}
            <span style={{ color: 'var(--line)' }}>|</span>
            {(['all', 'carrier', 'captive', 'commercial'] as const).map(st => (
              <button
                key={st}
                type="button"
                className={'btn btn-sm ' + (sourceTypeFilter === st ? 'btn-acc' : '')}
                onClick={() => setSourceTypeFilter(st)}
              >
                {st === 'all' ? 'All Sources' : st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-acc"
              onClick={() => {
                setRawEmail(SAMPLE_CAPTIVE_EMAIL);
                setEmailStep('paste');
                setEmailModalOpen(true);
              }}
            >
              + New from email (AI Intake)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setRawEmail('');
                setTitle('');
                setEmailStep('form');
                setEmailModalOpen(true);
              }}
            >
              + New job by hand
            </button>
          </div>
        </div>

        <div
          className="card-body"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 12,
            alignItems: 'center',
            borderBottom: '1px solid var(--line)',
            padding: '10px 18px',
            background: 'var(--bg-soft)',
          }}
        >
          <select value={sourceIdFilter} onChange={e => setSourceIdFilter(e.target.value)} style={{ fontSize: 12.5 }}>
            <option value="all">Every source ({sources.length})</option>
            {sources.map(s => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.source_type})
              </option>
            ))}
          </select>

          <select value={programFilter} onChange={e => setProgramFilter(e.target.value)} style={{ fontSize: 12.5 }}>
            <option value="all">Every program ({engagements.length})</option>
            {engagements.map(e => (
              <option key={e.id} value={e.id}>
                {e.title}
              </option>
            ))}
          </select>

          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ fontSize: 12.5 }}>
            <option value="open">Open &amp; Unbilled</option>
            <option value="all">Every status</option>
            <option value="received">Received</option>
            <option value="scheduled">Scheduled</option>
            <option value="visit_done">Visit done, writing</option>
            <option value="in_qc">In QC</option>
            <option value="sent_back">Sent Back (Needs Fix)</option>
            <option value="delivered">Delivered</option>
          </select>

          {canViewFees && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
              <input type="checkbox" checked={unbilledOnly} onChange={e => setUnbilledOnly(e.target.checked)} />
              <span>Unbilled only</span>
            </label>
          )}
        </div>

        {/* Work Queue Table */}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Job / Carrier Ref</th>
                <th>Policyholder &amp; Site</th>
                <th>Source / Program</th>
                <th>Service</th>
                <th>Assigned To</th>
                <th>Visit / Due</th>
                <th>{canViewFees ? 'Fee & Hours' : 'Hours (Logged / Budget)'}</th>
                <th>Status</th>
                {canViewFees && <th>Billed</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map(j => {
                const st = STATUS_LABELS[j.status] || { label: j.status, tone: '' };
                const next = NEXT_STATUS[j.status];
                return (
                  <tr key={j.id}>
                    <td>
                      <button
                        type="button"
                        onClick={() => openJobDrawer(j)}
                        style={{
                          background: 'none',
                          border: 0,
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                          fontWeight: 600,
                          color: 'var(--ink)',
                        }}
                      >
                        {j.title}
                      </button>
                      <div className="mono muted" style={{ fontSize: 11 }}>
                        {j.id} · {j.carrier_ref || 'NO-REF'}
                      </div>
                    </td>
                    <td>
                      {j.member_id ? (
                        <Link href={`/members/${j.member_id}`} style={{ fontWeight: 600 }}>
                          {j.insured_name}
                        </Link>
                      ) : (
                        <div style={{ fontWeight: 600 }}>{j.insured_name}</div>
                      )}
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {j.site_address || j.site_name || 'Primary location'}
                      </div>
                      {j.site_contact && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          Contact: {j.site_contact} {j.contact_phone ? `· ${j.contact_phone}` : ''}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ fontSize: 12.5, fontWeight: 600 }}>{j.source_name || 'Direct Commercial'}</div>
                      {j.referral_name && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          via {j.referral_name}
                        </div>
                      )}
                      {j.program_title && (
                        <div className="muted" style={{ fontSize: 11, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {j.program_title}
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: 12.5 }}>{j.service_type}</td>
                    <td>
                      {j.assigned_to_name ? (
                        <span style={{ fontWeight: 600, fontSize: 12.5 }}>{j.assigned_to_name}</span>
                      ) : (
                        <Link href="/assignments" className="chip warn">
                          Unassigned →
                        </Link>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 11.5 }}>
                      <div>Visit: {j.visit_scheduled_date || 'TBD'}</div>
                      <div className="muted">Due: {j.due_date || '—'}</div>
                    </td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {j.can_view_fees && j.fee !== null ? (
                        <>
                          <div>${Number(j.fee).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                          <div className="muted" style={{ fontSize: 11, fontWeight: 400 }}>
                            {Number(j.logged_hours || 0).toFixed(1)} / {Number(j.budgeted_hours || 0).toFixed(1)} hrs
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            {Number(j.logged_hours || 0).toFixed(1)} / {Number(j.budgeted_hours || 0).toFixed(1)} hrs
                          </div>
                          <div className="muted" style={{ fontSize: 10.5, fontWeight: 400 }}>
                            Hours-only mode
                          </div>
                        </>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                        <span className={'chip ' + st.tone}>{st.label}</span>
                        {j.status === 'sent_back' && j.qc_notes && (
                          <span className="muted" style={{ fontSize: 10.5, maxWidth: 190, lineHeight: 1.3 }}>
                            &ldquo;{String(j.qc_notes).slice(0, 80)}{String(j.qc_notes).length > 80 ? '…' : ''}&rdquo;
                          </span>
                        )}
                        {j.status === 'sent_back' && j.quick_report_id && (
                          <Link href={`/field/quick-report?edit=${j.quick_report_id}`} className="btn btn-sm" style={{ fontSize: 10.5, padding: '2px 7px' }}>
                            Fix Report →
                          </Link>
                        )}
                        {j.status === 'sent_back' && !j.quick_report_id && j.inspection_id && (
                          <Link href={`/field/${j.inspection_id}`} className="btn btn-sm" style={{ fontSize: 10.5, padding: '2px 7px' }}>
                            Fix Inspection →
                          </Link>
                        )}
                        {next && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={qcBusy}
                            style={{ fontSize: 10.5, padding: '2px 7px' }}
                            onClick={() => advanceStatus(j.id, next.next)}
                          >
                            {next.btn} →
                          </button>
                        )}
                        {j.status === 'in_qc' && canApproveQc && (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={qcBusy}
                              style={{ fontSize: 10.5, padding: '2px 7px', height: 26 }}
                              onClick={() => advanceStatus(j.id, 'delivered')}
                            >
                              Approve &amp; Deliver ✓
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={qcBusy}
                              style={{ fontSize: 10.5, padding: '2px 7px', height: 26, color: 'var(--bad)', borderColor: 'var(--bad)' }}
                              onClick={() => {
                                setSendBackTarget(j);
                                setSendBackNote('');
                              }}
                            >
                              Send Back ↩
                            </button>
                          </div>
                        )}
                        {j.status === 'in_qc' && !canApproveQc && (
                          <span className="muted" style={{ fontSize: 10.5 }}>Awaiting QC approval</span>
                        )}
                      </div>
                    </td>
                    {canViewFees && (
                      <td>
                        {j.billed ? (
                          <span className="chip ok">Billed ✓</span>
                        ) : j.status === 'delivered' ? (
                          <button type="button" className="btn btn-sm btn-acc" onClick={() => billJob(j.id)}>
                            Bill
                          </button>
                        ) : (
                          <span className="muted mono" style={{ fontSize: 11 }}>
                            —
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* "New from email" AI Intake Modal (Matches 00:18 - 01:05 in Video) */}
      {emailModalOpen && (
        <div className="scrim" onClick={() => setEmailModalOpen(false)}>
          <div
            className="drawer"
            style={{ width: emailStep === 'form' ? 'min(1080px, 96vw)' : 'min(680px, 95vw)' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="drawer-head">
              <div>
                <div className="kicker">Loss Control Work Queue · AI Intake</div>
                <div style={{ font: '700 20px var(--fh)', textTransform: 'uppercase' }}>
                  {emailStep === 'paste' ? 'New Job from Email or Request File' : 'Verify Extracted Job & Dispatch'}
                </div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setEmailModalOpen(false)}>
                Close ✕
              </button>
            </div>

            <div className="drawer-body">
              {emailStep === 'paste' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                    Paste a loss-control request email from a carrier, captive, or broker (or upload a <code>.eml</code>,{' '}
                    <code>.txt</code>, <code>.pdf</code>, or <code>.docx</code> request sheet). Our configured AI model (AWS
                    Bedrock Qwen / Azure AI / Local Engine) will extract the policyholder, carrier ref, fee, program, and site
                    contact automatically.
                  </p>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setRawEmail(SAMPLE_CAPTIVE_EMAIL)}
                    >
                      Load Sample Captive Request (Cal Plains Roofing)
                    </button>
                    <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                      Upload .eml / .txt / .pdf / .docx
                      <input
                        type="file"
                        accept=".eml,.txt,.pdf,.docx"
                        onChange={handleFileUpload}
                        style={{ display: 'none' }}
                      />
                    </label>
                  </div>

                  <div className="field">
                    <label>Request Email or Document Text</label>
                    <textarea
                      rows={13}
                      value={rawEmail}
                      onChange={e => setRawEmail(e.target.value)}
                      placeholder="Paste carrier or broker request email here..."
                      className="mono"
                      style={{ fontSize: 12 }}
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                    <button type="button" className="btn" onClick={() => setEmailStep('form')}>
                      Skip, fill by hand →
                    </button>
                    <button
                      type="button"
                      className="btn btn-acc"
                      disabled={readingEmail || !rawEmail.trim()}
                      onClick={handleReadEmail}
                    >
                      {readingEmail ? 'Reading email with AI...' : 'Read it (Extract Job Fields) →'}
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSaveJob}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: rawEmail ? '1.35fr 0.9fr' : '1fr',
                    gap: 20,
                    alignItems: 'start',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {aiModelBadge && (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--bg-soft)', padding: '8px 12px', borderRadius: 4, border: '1px solid var(--line)' }}>
                        <span style={{ fontSize: 12, fontWeight: 600 }}>
                          ✓ Pre-filled from email via <span className="mono">{aiModelBadge}</span>
                        </span>
                        <button type="button" className="btn btn-sm" onClick={() => setEmailStep('paste')}>
                          ← Re-read email
                        </button>
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 10 }}>
                      <div className="field">
                        <label>Title</label>
                        <input type="text" required value={title} onChange={e => setTitle(e.target.value)} />
                      </div>
                      <div className="field">
                        <label>Carrier Reference</label>
                        <input type="text" value={carrierRef} onChange={e => setCarrierRef(e.target.value)} className="mono" />
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div className="field">
                        <label>Service</label>
                        <input type="text" required value={serviceType} onChange={e => setServiceType(e.target.value)} />
                      </div>
                      <div className="field">
                        <label>Insured / Policyholder</label>
                        <input type="text" required value={insuredName} onChange={e => setInsuredName(e.target.value)} />
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div className="field">
                        <label>Requested By (Broker / Underwriter)</label>
                        <input type="text" value={requestedBy} onChange={e => setRequestedBy(e.target.value)} />
                      </div>
                      <div className="field">
                        <label>Site Address</label>
                        <input type="text" value={siteAddress} onChange={e => setSiteAddress(e.target.value)} />
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                      <div className="field">
                        <label>Site Contact</label>
                        <input type="text" value={siteContact} onChange={e => setSiteContact(e.target.value)} />
                      </div>
                      <div className="field">
                        <label>Contact Phone</label>
                        <input type="text" value={contactPhone} onChange={e => setContactPhone(e.target.value)} />
                      </div>
                      <div className="field">
                        <label>Contact Email</label>
                        <input type="email" value={contactEmail} onChange={e => setContactEmail(e.target.value)} />
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 10 }}>
                      <div className="field">
                        <label>Program / Engagement</label>
                        <select value={engagementId} onChange={e => setEngagementId(e.target.value)}>
                          <option value="">— Standalone / Direct Commercial —</option>
                          {engagements.map(eng => (
                            <option key={eng.id} value={eng.id}>
                              {eng.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label>Policyholder (Member Record)</label>
                        <select value={memberId} onChange={e => setMemberId(e.target.value)}>
                          <option value="">Auto-match or create &ldquo;{insuredName || 'New Member'}&rdquo;</option>
                          {members.map(m => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.city})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                      {canViewFees ? (
                        <div className="field">
                          <label>Fee ($) &amp; Hrs</label>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 80px', gap: 6 }}>
                            <input type="number" step="0.01" value={fee} onChange={e => setFee(e.target.value)} className="mono" />
                            <input type="number" step="0.5" value={budgetedHours} onChange={e => setBudgetedHours(e.target.value)} className="mono" title="Budgeted hours" />
                          </div>
                        </div>
                      ) : (
                        <div className="field">
                          <label>Budgeted Hours</label>
                          <input type="number" step="0.5" value={budgetedHours} onChange={e => setBudgetedHours(e.target.value)} className="mono" />
                        </div>
                      )}
                      <div className="field">
                        <label>Status</label>
                        <select value={jobStatus} onChange={e => setJobStatus(e.target.value)}>
                          <option value="received">Received</option>
                          <option value="scheduled">Scheduled</option>
                          <option value="visit_done">Visit done, writing</option>
                          <option value="in_qc">In QC</option>
                          <option value="delivered">Delivered</option>
                        </select>
                      </div>
                      <div className="field">
                        <label>Assigned To</label>
                        <select value={assignedTo} onChange={e => setAssignedTo(e.target.value)}>
                          <option value="">— Unassigned —</option>
                          {staff.map(u => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({u.role})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                      <div className="field">
                        <label>Received Date</label>
                        <input type="date" value={receivedDate} onChange={e => setReceivedDate(e.target.value)} />
                      </div>
                      <div className="field">
                        <label>Due Date</label>
                        <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
                      </div>
                      <div className="field">
                        <label>Visit Scheduled Date</label>
                        <input type="date" value={visitScheduledDate} onChange={e => setVisitScheduledDate(e.target.value)} />
                      </div>
                    </div>

                    <div className="field">
                      <label>Notes &amp; Special Instructions</label>
                      <textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} />
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                      <button type="button" className="btn" onClick={() => setEmailModalOpen(false)}>
                        Cancel
                      </button>
                      <button type="submit" className="btn btn-acc" disabled={savingJob}>
                        {savingJob ? 'Creating Job & Route Stop...' : 'Create Job & Add to Work Queue'}
                      </button>
                    </div>
                  </div>

                  {rawEmail && (
                    <div
                      style={{
                        background: 'var(--bg-soft)',
                        border: '1px solid var(--line)',
                        borderRadius: 4,
                        padding: 14,
                        position: 'sticky',
                        top: 0,
                      }}
                    >
                      <div className="kicker" style={{ marginBottom: 6 }}>
                        Original Request Email (Preserved Side-by-Side)
                      </div>
                      <pre
                        className="mono"
                        style={{
                          margin: 0,
                          fontSize: 11.5,
                          whiteSpace: 'pre-wrap',
                          maxHeight: 520,
                          overflowY: 'auto',
                          color: 'var(--ink-2)',
                        }}
                      >
                        {rawEmail}
                      </pre>
                    </div>
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Job Detail Drawer */}
      {selectedJob && (
        <div className="scrim" onClick={() => setSelectedJob(null)}>
          <div className="drawer" onClick={e => e.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <div className="kicker">
                  {selectedJob.id} · {selectedJob.carrier_ref || 'Direct Job'}
                </div>
                <div style={{ font: '700 20px var(--fh)', textTransform: 'uppercase' }}>{selectedJob.title}</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setSelectedJob(null)}>
                Close ✕
              </button>
            </div>
            <div className="drawer-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <div className="kicker">Insured / Policyholder</div>
                  <div style={{ fontWeight: 600 }}>{selectedJob.insured_name}</div>
                  <div className="muted" style={{ fontSize: 12 }}>{selectedJob.site_address}</div>
                </div>
                <div>
                  <div className="kicker">Site Contact</div>
                  <div style={{ fontWeight: 600 }}>{selectedJob.site_contact || '—'}</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {selectedJob.contact_phone} · {selectedJob.contact_email}
                  </div>
                </div>
                <div>
                  <div className="kicker">Program / Engagement</div>
                  <div style={{ fontWeight: 600 }}>{selectedJob.program_title || 'Direct Commercial'}</div>
                  <div className="muted" style={{ fontSize: 12 }}>Requested by: {selectedJob.requested_by || '—'}</div>
                </div>
                <div>
                  <div className="kicker">
                    {selectedJob.can_view_fees && selectedJob.fee !== null ? 'Approved Fee, Hours & Billing' : 'Budgeted & Logged Hours'}
                  </div>
                  <div className="mono" style={{ fontWeight: 700, fontSize: 16 }}>
                    {selectedJob.can_view_fees && selectedJob.fee !== null
                      ? `$${Number(selectedJob.fee).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
                      : `${Number(selectedJob.logged_hours || 0).toFixed(1)} / ${Number(selectedJob.budgeted_hours || 0).toFixed(1)} hrs`}
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {selectedJob.can_view_fees && selectedJob.fee !== null
                      ? `${Number(selectedJob.logged_hours || 0).toFixed(1)} / ${Number(selectedJob.budgeted_hours || 0).toFixed(1)} hrs · ${selectedJob.billed ? `Billed on ${selectedJob.billed_at}` : 'Unbilled'}`
                      : 'Hours-only visibility active'}
                  </div>
                </div>
              </div>

              {selectedJob.notes && (
                <div>
                  <div className="kicker">Notes &amp; Special Instructions</div>
                  <p style={{ margin: '4px 0 0', fontSize: 13 }}>{selectedJob.notes}</p>
                </div>
              )}

              {selectedJob.raw_email_text && (
                <div>
                  <div className="kicker">Original Intake Email</div>
                  <pre
                    className="mono"
                    style={{
                      background: 'var(--bg-soft)',
                      padding: 12,
                      border: '1px solid var(--line)',
                      fontSize: 11.5,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {selectedJob.raw_email_text}
                  </pre>
                </div>
              )}

              {selectedJob.qc_notes && (
                <div
                  style={{
                    padding: 12,
                    border: `1px solid ${selectedJob.status === 'sent_back' ? 'var(--bad)' : 'var(--div)'}`,
                    background: selectedJob.status === 'sent_back' ? 'var(--bad1)' : 'var(--bg-soft)',
                    borderRadius: 6,
                  }}
                >
                  <div className="kicker" style={{ color: selectedJob.status === 'sent_back' ? 'var(--bad)' : undefined }}>
                    Latest QC Feedback{selectedJob.qc_reviewer_name ? ` · ${selectedJob.qc_reviewer_name}` : ''}
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: 13, whiteSpace: 'pre-wrap' }}>{selectedJob.qc_notes}</p>
                </div>
              )}

              {jobQcEvents.length > 0 && (
                <div>
                  <div className="kicker" style={{ marginBottom: 6 }}>QC Review History ({jobQcEvents.length})</div>
                  <div className="timeline">
                    {jobQcEvents.map(ev => (
                      <div key={ev.id}>
                        <div className="kicker">
                          {String(ev.action).replace(/_/g, ' ')} · {ev.actor_name} · {String(ev.created_at).slice(0, 16)}
                        </div>
                        {ev.note && <div style={{ fontSize: 12.5, whiteSpace: 'pre-wrap' }}>{ev.note}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
                {selectedJob.inspection_id && (
                  <>
                    <Link href={`/inspections/${selectedJob.inspection_id}/report`} target="_blank" className="btn btn-sm">
                      View Inspection Report ↗
                    </Link>
                    {selectedJob.status !== 'delivered' && (
                      <Link href={`/field/${selectedJob.inspection_id}`} className="btn btn-sm btn-acc">
                        {selectedJob.status === 'sent_back' ? 'Fix Inspection in Field App →' : 'Open Inspection Runner →'}
                      </Link>
                    )}
                  </>
                )}
                {selectedJob.quick_report_id && (
                  <>
                    <Link href={`/quick-reports/${selectedJob.quick_report_id}/report`} target="_blank" className="btn btn-sm">
                      View Quick Report PDF ↗
                    </Link>
                    {selectedJob.status !== 'delivered' && (
                      <Link href={`/field/quick-report?edit=${selectedJob.quick_report_id}`} className="btn btn-sm btn-acc">
                        {selectedJob.status === 'sent_back' ? 'Fix Quick Report →' : 'Edit Quick Report →'}
                      </Link>
                    )}
                  </>
                )}
                {selectedJob.status === 'in_qc' && canApproveQc && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={qcBusy}
                      onClick={() => advanceStatus(selectedJob.id, 'delivered')}
                    >
                      Approve QC &amp; Deliver ✓
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={qcBusy}
                      style={{ color: 'var(--bad)', borderColor: 'var(--bad)' }}
                      onClick={() => {
                        setSendBackTarget(selectedJob);
                        setSendBackNote('');
                      }}
                    >
                      Send Back to Consultant ↩
                    </button>
                  </>
                )}
                {(selectedJob.status === 'visit_done' || selectedJob.status === 'sent_back') && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={qcBusy}
                    onClick={() => advanceStatus(selectedJob.id, 'in_qc')}
                  >
                    {selectedJob.status === 'sent_back' ? 'Resubmit to QC →' : 'Submit for QC →'}
                  </button>
                )}
                <Link href={`/field/route`} className="btn btn-sm">
                  View on Inspector Route →
                </Link>
                <Link href={`/field/capture?job=${selectedJob.id}`} className="btn btn-sm">
                  Open AI Quick Capture →
                </Link>
                {!selectedJob.quick_report_id && (
                  <Link href={`/field/quick-report?job=${selectedJob.id}`} className="btn btn-sm btn-acc">
                    Draft AI Quick Report →
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* QC Send-Back Feedback Modal */}
      {sendBackTarget && (
        <div className="scrim" onClick={() => setSendBackTarget(null)} style={{ zIndex: 70 }}>
          <div
            className="drawer"
            style={{ width: 'min(520px, 95vw)', height: 'auto', top: 'auto', bottom: 0 }}
            onClick={e => e.stopPropagation()}
          >
            <div className="drawer-head">
              <div>
                <div className="kicker" style={{ color: 'var(--bad)' }}>Send Back from QC · {sendBackTarget.id}</div>
                <div style={{ font: '700 18px var(--fh)' }}>Request Consultant Revisions</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setSendBackTarget(null)}>
                Close ✕
              </button>
            </div>
            <form
              className="drawer-body"
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              onSubmit={e => {
                e.preventDefault();
                if (!sendBackNote.trim()) return;
                advanceStatus(sendBackTarget.id, 'sent_back', sendBackNote);
              }}
            >
              <div className="note">
                Send <strong>{sendBackTarget.title}</strong> back to{' '}
                <strong>{sendBackTarget.assigned_to_name || 'the assigned consultant'}</strong> so they can fix the report and resubmit for QC.
              </div>
              <div className="field">
                <label style={{ color: 'var(--bad)' }}>Required Revision Feedback</label>
                <textarea
                  rows={4}
                  required
                  value={sendBackNote}
                  onChange={e => setSendBackNote(e.target.value)}
                  placeholder="Describe what needs to be corrected, clarified, or re-documented…"
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-sm" onClick={() => setSendBackTarget(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-sm"
                  disabled={qcBusy || !sendBackNote.trim()}
                  style={{ background: 'var(--bad)', borderColor: 'var(--bad)', color: '#fff' }}
                >
                  {qcBusy ? 'Sending Back…' : 'Send Back to Consultant'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

