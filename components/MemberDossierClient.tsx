'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Frame, Pill } from './ui';
import CrmNoteComposer from './CrmNoteComposer';

type TabKey = 'overview' | 'notes' | 'sites_contacts' | 'inspections_recs' | 'engagements' | 'osha_ita';

function fmtDollars(amount: number | null | undefined) {
  if (amount == null || !Number.isFinite(Number(amount))) return 'Restricted';
  return Number(amount).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  });
}

export default function MemberDossierClient({
  dossier,
  canInternalNotes,
  canManageCrm,
}: {
  dossier: any;
  canInternalNotes: boolean;
  canManageCrm: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>('overview');
  const [replyToNoteId, setReplyToNoteId] = useState<string | null>(null);

  // Add/Edit Contact state
  const [contactId, setContactId] = useState<string | null>(null);
  const [cName, setCName] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cTitle, setCTitle] = useState('');
  const [cTags, setCTags] = useState('');
  const [cPrimary, setCPrimary] = useState(false);
  const [savingContact, setSavingContact] = useState(false);
  const [contactMsg, setContactMsg] = useState<string | null>(null);

  const m = dossier.member;
  const canViewFees: boolean = Boolean(dossier.canViewFees);
  const flags: any[] = dossier.flags || [];
  const flagMap = useMemo(() => Object.fromEntries(flags.map(f => [f.code, f])), [flags]);

  const pinnedNotes = useMemo(() => (dossier.notes || []).filter((n: any) => n.pin_for_next_visit), [dossier.notes]);
  const openRecs = useMemo(
    () => (dossier.recommendations || []).filter((r: any) => r.status === 'open' || r.status === 'assumed'),
    [dossier.recommendations]
  );

  function editContact(c: any) {
    setContactId(c.id);
    setCName(c.name || '');
    setCEmail(c.email || '');
    setCPhone(c.phone || '');
    setCTitle(c.title || '');
    setCTags((c.tags || []).join(', '));
    setCPrimary(Boolean(c.is_primary));
    setTab('sites_contacts');
  }

  function resetContactForm() {
    setContactId(null);
    setCName('');
    setCEmail('');
    setCPhone('');
    setCTitle('');
    setCTags('');
    setCPrimary(false);
  }

  async function saveContact(e: React.FormEvent) {
    e.preventDefault();
    if (!cName.trim() || !cEmail.trim()) return;
    setSavingContact(true);
    setContactMsg(null);
    const res = await fetch('/api/crm', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert_contact',
        memberId: m.id,
        contactId,
        name: cName,
        email: cEmail,
        phone: cPhone,
        title: cTitle,
        tags: cTags,
        isPrimary: cPrimary,
      }),
    });
    const d = await res.json();
    setSavingContact(false);
    if (!res.ok) {
      setContactMsg(d.error || 'Could not save contact.');
      return;
    }
    setContactMsg(d.message || 'Saved.');
    resetContactForm();
    router.refresh();
  }

  async function togglePin(noteId: string) {
    await fetch('/api/crm', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_pin', noteId }),
    });
    router.refresh();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Top KPI Strip */}
      <div className="stats">
        <div className="stat">
          <div className="k">Pinned Pre-Visit Briefs</div>
          <div className="v">{pinnedNotes.length}</div>
        </div>
        <div className="stat">
          <div className="k">Open Recommendations</div>
          <div className="v" style={{ color: openRecs.length > 0 ? 'var(--bad)' : undefined }}>{openRecs.length}</div>
        </div>
        <div className="stat">
          <div className="k">Sites / Jurisdictions</div>
          <div className="v">{m.sites?.length || 0}</div>
        </div>
        <div className="stat">
          <div className="k">Upcoming Scheduled Visits</div>
          <div className="v">{dossier.upcomingVisits?.length || 0}</div>
        </div>
        <div className="stat">
          <div className="k">OSHA History Pulls</div>
          <div className="v">{dossier.oshaInspections?.length || 0}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs">
        {([
          ['overview', 'Overview & Hierarchy'],
          ['notes', `CRM Notes & Files (${dossier.notes?.length || 0})`],
          ['sites_contacts', `Sites & Contacts (${m.sites?.length || 0} / ${dossier.contacts?.length || 0})`],
          ['inspections_recs', `Inspections & Recs (${dossier.inspections?.length || 0})`],
          ['engagements', `${canViewFees ? 'Engagements, Hours & Fees' : 'Engagements & Hours'} (${dossier.engagements?.length || 0})`],
          ['osha_ita', `OSHA Enforcement & 300A (${dossier.oshaInspections?.length || 0})`],
        ] as [TabKey, string][]).map(([k, label]) => (
          <button key={k} type="button" className={'tab ' + (tab === k ? 'on' : '')} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,0.9fr)', gap: 16, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Frame>
              <div className="panel-head">
                <h2>Account Profile &amp; Classification</h2>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {m.group_name && <Pill kind="acc">{m.group_code} · {m.group_name}</Pill>}
                  {m.watch_tier && <Pill kind={m.watch_tier === 'critical' ? 'danger' : 'amber'}>Watch: {m.watch_tier}</Pill>}
                  {m.shield_brand && <Pill kind="line">{m.shield_brand}</Pill>}
                </div>
              </div>
              <div style={{ padding: 16 }}>
                <dl className="facts" style={{ margin: 0 }}>
                  <div><dt>Industry / Subsector</dt><dd>{m.industry || '—'} {m.subsector_code ? `· ${m.subsector_code}` : ''}</dd></div>
                  <div><dt>NAICS / SIC</dt><dd className="mono">{m.naics_code || '—'} / {m.sic_code || '—'}</dd></div>
                  <div><dt>Headquarters / City</dt><dd>{m.city || '—'}</dd></div>
                  <div><dt>Employees</dt><dd>{m.employee_count ?? '—'}</dd></div>
                  <div><dt>Broker / Source</dt><dd>{m.broker_firm || 'Direct'} {m.underwriting_rep ? `· UW: ${m.underwriting_rep}` : ''}</dd></div>
                  <div><dt>Primary Contact</dt><dd>{m.contact || '—'} {m.contact_email ? `(${m.contact_email})` : ''}</dd></div>
                  <div><dt>OSHA Establishment</dt><dd>{m.osha_establishment_name || m.name} {m.osha_establishment_id ? `(ITA #${m.osha_establishment_id})` : ''}</dd></div>
                  <div><dt>Assigned Field Crew</dt><dd>{m.team?.map((t: any) => `${t.name} (${t.role})`).join(', ') || 'Unassigned'}</dd></div>
                </dl>
                {m.flags?.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
                    {m.flags.map((fl: string) => <Pill key={fl} kind="amber">⚑ {fl}</Pill>)}
                  </div>
                )}
              </div>
            </Frame>

            {m.relationships?.length > 0 && (
              <Frame>
                <div className="panel-head"><h2>Corporate Hierarchy &amp; Linked Accounts</h2></div>
                <div className="table-wrap">
                  <table className="tbl">
                    <thead>
                      <tr><th>Relationship</th><th>Related Account</th></tr>
                    </thead>
                    <tbody>
                      {m.relationships.map((r: any) => {
                        const isFrom = r.from_member_id === m.id;
                        const targetId = isFrom ? r.to_member_id : r.from_member_id;
                        const targetName = isFrom ? r.to_name : r.from_name;
                        return (
                          <tr key={r.id}>
                            <td className="mono">{r.relationship_code}</td>
                            <td><Link href={`/members/${targetId}`} style={{ fontWeight: 600 }}>{targetName} →</Link></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Frame>
            )}

            <Frame>
              <div className="panel-head"><h2>Upcoming Scheduled Site Visits</h2></div>
              {dossier.upcomingVisits?.length ? (
                <div className="table-wrap">
                  <table className="tbl">
                    <thead>
                      <tr><th>Date</th><th>Site</th><th>Form</th><th>Lead</th><th>Status</th></tr>
                    </thead>
                    <tbody>
                      {dossier.upcomingVisits.map((v: any) => (
                        <tr key={v.id}>
                          <td className="mono">{v.scheduled_for}</td>
                          <td>{v.site}</td>
                          <td>{v.form_code}</td>
                          <td>{v.lead || 'Unassigned'}</td>
                          <td><Pill kind={v.confirm_status === 'confirmed' ? 'ok' : 'line'}>{v.confirm_status || 'scheduled'}</Pill></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ padding: 16, fontSize: 13, color: 'var(--n6)' }}>No upcoming scheduled visits.</div>
              )}
            </Frame>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Frame className="strong">
              <div className="panel-head">
                <h2>Pinned Pre-Visit Briefings</h2>
                <button type="button" className="btn btn-sm" onClick={() => setTab('notes')}>All Notes →</button>
              </div>
              <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {pinnedNotes.length === 0 && (
                  <div style={{ fontSize: 13, color: 'var(--n6)' }}>No pinned pre-visit briefings yet. Pin a gate code, PPE alert, or coaching note below.</div>
                )}
                {pinnedNotes.map((n: any) => (
                  <div key={n.id} style={{ padding: '10px 12px', border: '1px solid var(--line)', borderLeft: '4px solid var(--acc)', background: 'var(--bg)' }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>{n.subject}</div>
                    <div className="sub" style={{ marginTop: 2 }}>
                      {n.site_name || 'Account-Wide'} · {n.author_name} · {String(n.activity_date).slice(0, 10)}
                    </div>
                    <p style={{ margin: '6px 0 0', fontSize: 12.5, whiteSpace: 'pre-wrap' }}>{n.body}</p>
                    {(n.flags || []).length > 0 && (
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                        {n.flags.map((fc: string) => (
                          <span key={fc} className="pill" style={{ background: flagMap[fc]?.color || 'var(--n7)', color: '#fff' }}>⚑ {fc}</span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Frame>

            {canManageCrm && (
              <CrmNoteComposer
                members={[m]}
                flags={flags}
                defaultMemberId={m.id}
                canInternalNotes={canInternalNotes}
                compact
              />
            )}
          </div>
        </div>
      )}

      {tab === 'notes' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.4fr) minmax(320px,0.9fr)', gap: 16, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {(dossier.notes || []).length === 0 && (
              <Frame style={{ padding: 20, color: 'var(--n6)', fontSize: 13 }}>No CRM notes recorded for this account yet.</Frame>
            )}
            {(dossier.notes || []).map((n: any) => (
              <Frame
                key={n.id}
                className={n.pin_for_next_visit ? 'strong' : ''}
                style={{
                  padding: '14px 16px',
                  borderLeft: n.visibility === 'internal_admin_qc' ? '4px solid var(--bad)' : n.pin_for_next_visit ? '4px solid var(--acc)' : undefined,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {n.pin_for_next_visit ? <Pill kind="acc">Pinned Pre-Visit</Pill> : null}
                    {n.visibility === 'internal_admin_qc' && <Pill kind="danger">Internal Admin/QC Only</Pill>}
                    <Pill kind="neutral">{String(n.category).replace(/_/g, ' ')}</Pill>
                    <span className="kicker">{n.department}</span>
                  </div>
                  {canManageCrm && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn btn-sm" onClick={() => togglePin(n.id)}>
                        {n.pin_for_next_visit ? 'Unpin' : 'Pin Next Visit'}
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => setReplyToNoteId(p => (p === n.id ? null : n.id))}>
                        Reply
                      </button>
                    </div>
                  )}
                </div>
                <div style={{ fontWeight: 700, fontSize: 15, marginTop: 8 }}>{n.subject}</div>
                <div className="sub">
                  {n.site_name || 'Account-Wide'} · By {n.author_name} · <span className="mono">{n.activity_date}</span>
                </div>
                <p style={{ margin: '8px 0 0', fontSize: 13.5, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{n.body}</p>
                {(n.flags || []).length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {n.flags.map((fc: string) => (
                      <span key={fc} className="pill" style={{ background: flagMap[fc]?.color || 'var(--n7)', color: '#fff' }}>⚑ {fc}</span>
                    ))}
                  </div>
                )}
                {(n.attachments || []).length > 0 && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--div2)' }}>
                    {n.attachments.map((att: any) => (
                      <a key={att.id} href={`/api/files/${att.stored_file_id}`} target="_blank" rel="noreferrer" className="btn btn-sm">
                        📎 {att.display_name} ↗
                      </a>
                    ))}
                  </div>
                )}
                {replyToNoteId === n.id && canManageCrm && (
                  <div style={{ marginTop: 12 }}>
                    <CrmNoteComposer
                      members={[m]}
                      flags={flags}
                      defaultMemberId={m.id}
                      defaultSiteId={n.site_id || ''}
                      parentNoteId={n.id}
                      canInternalNotes={canInternalNotes}
                      compact
                      onSaved={() => setReplyToNoteId(null)}
                    />
                  </div>
                )}
              </Frame>
            ))}
          </div>
          {canManageCrm && (
            <CrmNoteComposer members={[m]} flags={flags} defaultMemberId={m.id} canInternalNotes={canInternalNotes} />
          )}
        </div>
      )}

      {tab === 'sites_contacts' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.2fr) minmax(300px,0.8fr)', gap: 16, alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Frame>
              <div className="panel-head"><h2>Sites &amp; Facilities ({m.sites?.length || 0})</h2></div>
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr><th>Site</th><th>Jurisdiction</th><th>Address</th><th>Headcount</th></tr>
                  </thead>
                  <tbody>
                    {(m.sites || []).map((st: any) => (
                      <tr key={st.id}>
                        <td style={{ fontWeight: 600 }}>{st.name}</td>
                        <td><Pill kind="line">{st.jurisdiction}</Pill></td>
                        <td style={{ fontSize: 12.5 }}>{st.address || st.city || '—'}</td>
                        <td>{st.employee_count ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Frame>

            <Frame>
              <div className="panel-head"><h2>Contacts &amp; Role Tags ({dossier.contacts?.length || 0})</h2></div>
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr><th>Name</th><th>Title</th><th>Email / Phone</th><th>Tags</th><th></th></tr>
                  </thead>
                  <tbody>
                    {(dossier.contacts || []).map((c: any) => (
                      <tr key={c.id}>
                        <td style={{ fontWeight: 600 }}>
                          {c.name} {c.is_primary ? <Pill kind="acc">Primary</Pill> : null}
                        </td>
                        <td>{c.title || '—'}</td>
                        <td style={{ fontSize: 12.5 }}>
                          <div>{c.email}</div>
                          {c.phone && <div className="muted">{c.phone}</div>}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {(c.tags || []).map((tg: string) => <Pill key={tg} kind="neutral">{tg}</Pill>)}
                          </div>
                        </td>
                        <td>
                          {canManageCrm && (
                            <button type="button" className="btn btn-sm" onClick={() => editContact(c)}>Edit</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Frame>
          </div>

          {canManageCrm && (
            <Frame>
              <div className="panel-head">
                <h2>{contactId ? 'Edit Contact' : 'Add Member Contact'}</h2>
                {contactId && (
                  <button type="button" className="btn btn-sm" onClick={resetContactForm}>New</button>
                )}
              </div>
              <form onSubmit={saveContact} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label className="field">
                  <span>Full Name *</span>
                  <input className="input" value={cName} onChange={e => setCName(e.target.value)} required />
                </label>
                <label className="field">
                  <span>Email *</span>
                  <input className="input" type="email" value={cEmail} onChange={e => setCEmail(e.target.value)} required />
                </label>
                <label className="field">
                  <span>Phone</span>
                  <input className="input" value={cPhone} onChange={e => setCPhone(e.target.value)} />
                </label>
                <label className="field">
                  <span>Title / Role</span>
                  <input className="input" placeholder="e.g. Plant EHS Manager" value={cTitle} onChange={e => setCTitle(e.target.value)} />
                </label>
                <label className="field">
                  <span>Tags (comma-separated)</span>
                  <input className="input" placeholder="SafetyLead, DecisionMaker, Claims" value={cTags} onChange={e => setCTags(e.target.value)} />
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input type="checkbox" checked={cPrimary} onChange={e => setCPrimary(e.target.checked)} />
                  <span>Primary account contact</span>
                </label>
                {contactMsg && <div style={{ fontSize: 12.5, color: 'var(--ok)' }}>{contactMsg}</div>}
                <button type="submit" className="btn btn-primary" disabled={savingContact}>
                  {savingContact ? 'Saving...' : contactId ? 'Update Contact' : 'Save Contact'}
                </button>
              </form>
            </Frame>
          )}
        </div>
      )}

      {tab === 'inspections_recs' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Frame>
            <div className="panel-head"><h2>Inspection &amp; Audit History ({dossier.inspections?.length || 0})</h2></div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Started</th><th>Form</th><th>Site</th><th>Consultant</th><th>Recs</th><th></th></tr>
                </thead>
                <tbody>
                  {(dossier.inspections || []).map((ins: any) => (
                    <tr key={ins.id}>
                      <td className="mono">{String(ins.started_at).slice(0, 10)}</td>
                      <td><strong>{ins.form_name}</strong> <span className="sub">({ins.form_code})</span></td>
                      <td>{ins.site_name} ({ins.jurisdiction})</td>
                      <td>{ins.consultant_name}</td>
                      <td>{ins.rec_count}</td>
                      <td><Link href={`/inspections/${ins.id}`} className="btn btn-sm">Open →</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Frame>

          <Frame>
            <div className="panel-head"><h2>Recommendations &amp; Corrective Actions ({dossier.recommendations?.length || 0})</h2></div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>#</th><th>Finding / Hazard</th><th>Site</th><th>Reg</th><th>Priority</th><th>Status</th><th>Due</th></tr>
                </thead>
                <tbody>
                  {(dossier.recommendations || []).map((r: any) => (
                    <tr key={r.id}>
                      <td className="mono">{r.rec_number}</td>
                      <td>
                        <Link href={`/recommendations/${r.id}`} style={{ fontWeight: 600 }}>{r.title}</Link>
                        {r.is_repeat ? <Pill kind="danger" style={{ marginLeft: 6 }}>Repeat</Pill> : null}
                      </td>
                      <td>{r.site_name}</td>
                      <td className="mono">{r.reg_code || '—'}</td>
                      <td><Pill kind={r.priority === 'High' || r.priority === 'Critical' ? 'danger' : 'amber'}>{r.priority}</Pill></td>
                      <td><Pill kind={r.status === 'corrected' ? 'ok' : r.status === 'open' ? 'danger' : 'line'}>{r.status}</Pill></td>
                      <td className="mono">{r.due_on || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Frame>
        </div>
      )}

      {tab === 'engagements' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {!canViewFees && (
            <div className="frame" style={{ padding: '10px 14px', fontSize: 13, background: 'var(--bg-soft)' }}>
              <strong>Hours-Only Visibility Active:</strong> Monetary fee &amp; contract rates are hidden for your role. Budgeted &amp; logged service hours remain visible below.
            </div>
          )}
          <Frame>
            <div className="panel-head"><h2>Contracts &amp; Engagements</h2></div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Program / Contract</th>
                    <th>Billing Model</th>
                    <th>Pace Status</th>
                    <th>Hours (Logged / Planned / Budget)</th>
                    {canViewFees && <th>Annual Budget / Spent</th>}
                  </tr>
                </thead>
                <tbody>
                  {(dossier.engagements || []).map((eg: any) => (
                    <tr key={eg.id}>
                      <td><strong>{eg.title}</strong></td>
                      <td>{eg.billing_model}</td>
                      <td><Pill kind={eg.status === 'on_pace' || eg.status === 'completed' ? 'ok' : 'amber'}>{eg.status}</Pill></td>
                      <td className="mono">
                        {Number(eg.logged_hours || 0).toFixed(1)}h / {Number(eg.planned_hours || 0).toFixed(1)}h / {Number(eg.annual_hours_budget || 0).toFixed(1)}h
                      </td>
                      {canViewFees && (
                        <td className="mono">
                          {eg.can_view_fees === false
                            ? 'Hours-Only Policy'
                            : `${fmtDollars(eg.annual_budget)} (${fmtDollars(eg.spent_to_date)} spent)`}
                        </td>
                      )}
                    </tr>
                  ))}
                  {(dossier.engagements || []).length === 0 && (
                    <tr><td colSpan={canViewFees ? 5 : 4} className="muted">No engagements linked to this account.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Frame>

          <Frame>
            <div className="panel-head"><h2>Work Queue Jobs ({dossier.jobs?.length || 0})</h2></div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Job</th><th>Status</th><th>Due / Visit</th><th>Hours (Logged / Budget)</th>{canViewFees && <th>Job Fee</th>}</tr>
                </thead>
                <tbody>
                  {(dossier.jobs || []).map((j: any) => (
                    <tr key={j.id}>
                      <td style={{ fontWeight: 600 }}>{j.title}</td>
                      <td><Pill kind="line">{j.status}</Pill></td>
                      <td className="mono">{j.visit_scheduled_date || j.due_date || '—'}</td>
                      <td className="mono">{Number(j.logged_hours || 0).toFixed(1)}h / {Number(j.budgeted_hours || 0).toFixed(1)}h</td>
                      {canViewFees && <td className="mono">{j.can_view_fees === false ? 'Hours-Only Policy' : fmtDollars(j.fee)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Frame>
        </div>
      )}

      {tab === 'osha_ita' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Frame>
            <div className="panel-head">
              <h2>FedOSHA &amp; Cal/OSHA Enforcement History ({dossier.oshaInspections?.length || 0})</h2>
              <Link href="/regulations" className="btn btn-sm">Open OSHA Connectors Hub →</Link>
            </div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Activity #</th><th>Source</th><th>Establishment</th><th>Open Date</th><th>Type</th><th>Violations</th><th>Current Penalty</th></tr>
                </thead>
                <tbody>
                  {(dossier.oshaInspections || []).map((oi: any) => (
                    <tr key={oi.id}>
                      <td className="mono">{oi.activity_nr}</td>
                      <td><Pill kind="line">{oi.jurisdiction_source}</Pill></td>
                      <td>{oi.estab_name}</td>
                      <td className="mono">{oi.open_date || '—'}</td>
                      <td>{oi.insp_type || '—'}</td>
                      <td>{oi.violations_count} ({oi.serious_willful_repeat_count} SWR)</td>
                      <td className="mono">${Number(oi.total_current_penalty || 0).toLocaleString()}</td>
                    </tr>
                  ))}
                  {(dossier.oshaInspections || []).length === 0 && (
                    <tr><td colSpan={7} className="muted">No pulled enforcement inspections yet. Pull live data from the Regulations → OSHA Connectors Hub.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Frame>

          <Frame>
            <div className="panel-head"><h2>Cited OSHA Standards &amp; Violations ({dossier.oshaViolations?.length || 0})</h2></div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Activity #</th><th>Citation</th><th>Standard Cited</th><th>Type</th><th>Issued</th><th>Current Penalty</th></tr>
                </thead>
                <tbody>
                  {(dossier.oshaViolations || []).map((ov: any) => (
                    <tr key={ov.id}>
                      <td className="mono">{ov.activity_nr}</td>
                      <td className="mono">{ov.citation_id}</td>
                      <td className="mono" style={{ fontWeight: 600 }}>{ov.standard_cited}</td>
                      <td><Pill kind={ov.viol_type === 'Serious' || ov.viol_type === 'Willful' ? 'danger' : 'line'}>{ov.viol_type || 'Other'}</Pill></td>
                      <td className="mono">{ov.issuance_date || '—'}</td>
                      <td className="mono">${Number(ov.current_penalty || 0).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Frame>

          <Frame>
            <div className="panel-head"><h2>OSHA Form 300A Electronic ITA Submissions ({dossier.itaSubmissions?.length || 0})</h2></div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Year</th><th>Establishment</th><th>Avg Emp / Hours</th><th>Deaths / DAFW / DJTR / Other</th><th>Env / Status</th><th>Confirmation ID</th></tr>
                </thead>
                <tbody>
                  {(dossier.itaSubmissions || []).map((s300: any) => (
                    <tr key={s300.id}>
                      <td className="mono" style={{ fontWeight: 700 }}>{s300.calendar_year}</td>
                      <td>{s300.establishment_name}</td>
                      <td className="mono">{s300.annual_average_employees} / {Number(s300.total_hours_worked || 0).toLocaleString()}h</td>
                      <td className="mono">{s300.deaths} / {s300.days_away_cases} / {s300.job_transfer_restriction_cases} / {s300.other_recordable_cases}</td>
                      <td><Pill kind={s300.status?.startsWith('submitted') ? 'ok' : 'acc'}>{s300.target_environment} · {s300.status}</Pill></td>
                      <td className="mono">{s300.ita_confirmation_id || 'Pending Submit'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Frame>
        </div>
      )}
    </div>
  );
}
