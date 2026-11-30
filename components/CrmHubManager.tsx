'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Frame, Pill } from './ui';
import CrmNoteComposer from './CrmNoteComposer';

export default function CrmHubManager({
  notes,
  flags,
  members,
  canInternalNotes,
  canCreateFlags,
}: {
  notes: any[];
  flags: any[];
  members: any[];
  canInternalNotes: boolean;
  canCreateFlags: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<'all' | 'pinned' | 'followups' | 'risk_alerts' | 'flags'>('all');
  const [search, setSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState('ALL');
  const [flagFilter, setFlagFilter] = useState('ALL');
  const [replyToNoteId, setReplyToNoteId] = useState<string | null>(null);

  // New Flag Form
  const [flagCode, setFlagCode] = useState('');
  const [flagLabel, setFlagLabel] = useState('');
  const [flagColor, setFlagColor] = useState('#4b2454');
  const [flagPreVisit, setFlagPreVisit] = useState(true);

  const flagMap = useMemo(() => Object.fromEntries(flags.map(f => [f.code, f])), [flags]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter(n => {
      if (tab === 'pinned' && !n.pin_for_next_visit) return false;
      if (tab === 'followups' && (!n.follow_up_due_on || n.follow_up_completed_at)) return false;
      if (tab === 'risk_alerts' && !['risk_alert', 'underwriting', 'qc_coaching'].includes(n.category)) return false;
      if (memberFilter !== 'ALL' && n.member_id !== memberFilter) return false;
      if (flagFilter !== 'ALL' && !(n.flags || []).includes(flagFilter)) return false;
      if (q) {
        const hay = `${n.subject} ${n.body} ${n.member_name} ${n.site_name || ''} ${n.author_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notes, tab, search, memberFilter, flagFilter]);

  async function togglePin(noteId: string) {
    await fetch('/api/crm', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_pin', noteId }),
    });
    router.refresh();
  }

  async function completeFollowup(noteId: string) {
    await fetch('/api/crm', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'complete_followup', noteId }),
    });
    router.refresh();
  }

  async function createFlag(e: React.FormEvent) {
    e.preventDefault();
    if (!flagCode.trim() || !flagLabel.trim()) return;
    await fetch('/api/crm', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'create_flag',
        code: flagCode,
        label: flagLabel,
        color: flagColor,
        isPreVisitAlert: flagPreVisit,
      }),
    });
    setFlagCode('');
    setFlagLabel('');
    router.refresh();
  }

  const pinnedCount = notes.filter(n => n.pin_for_next_visit).length;
  const openFollowupsCount = notes.filter(n => n.follow_up_due_on && !n.follow_up_completed_at).length;
  const internalCount = notes.filter(n => n.visibility === 'internal_admin_qc').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <div className="kpi" style={{ cursor: 'pointer' }} onClick={() => setTab('all')}>
          <div className="kicker">Total CRM Notes</div>
          <div className="kpi-num">{notes.length}</div>
          <div className="kpi-sub">Across {members.length} Member accounts</div>
        </div>
        <div className="kpi" style={{ cursor: 'pointer' }} onClick={() => setTab('pinned')}>
          <div className="kicker">Pinned Pre-Visit Briefs</div>
          <div className="kpi-num" style={{ color: 'var(--acc)' }}>{pinnedCount}</div>
          <div className="kpi-sub">Surfaced on Inspector Route &amp; Schedule</div>
        </div>
        <div className="kpi" style={{ cursor: 'pointer' }} onClick={() => setTab('followups')}>
          <div className="kicker">Open Follow-Ups</div>
          <div className="kpi-num" style={{ color: 'var(--warn)' }}>{openFollowupsCount}</div>
          <div className="kpi-sub">Scheduled action items</div>
        </div>
        <div className="kpi" style={{ cursor: 'pointer' }} onClick={() => setTab('risk_alerts')}>
          <div className="kicker">{canInternalNotes ? 'Internal Admin / QC Notes' : 'Risk & QC Alerts'}</div>
          <div className="kpi-num">
            {canInternalNotes
              ? internalCount
              : notes.filter(n => ['risk_alert', 'qc_coaching'].includes(n.category)).length}
          </div>
          <div className="kpi-sub">{canInternalNotes ? 'Hidden from field consultants' : 'Cross-department flags'}</div>
        </div>
      </div>

      <div className="detail">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Toolbar */}
          <Frame style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {(
                [
                  ['all', `All Notes (${notes.length})`],
                  ['pinned', `Pinned Pre-Visit (${pinnedCount})`],
                  ['followups', `Follow-Ups (${openFollowupsCount})`],
                  ['risk_alerts', 'Risk Alerts & UW/QC'],
                  ...(canCreateFlags ? [['flags', 'Manage Flags']] : []),
                ] as [typeof tab, string][]
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={'btn btn-sm ' + (tab === k ? 'btn-primary' : '')}
                  onClick={() => setTab(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {tab !== 'flags' && (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <input
                  className="input"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search notes, sites, contacts, or keywords..."
                  style={{ flex: '1 1 220px' }}
                />
                <select className="select" value={memberFilter} onChange={e => setMemberFilter(e.target.value)} style={{ width: 'auto', minWidth: 180 }}>
                  <option value="ALL">All Members</option>
                  {members.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <select className="select" value={flagFilter} onChange={e => setFlagFilter(e.target.value)} style={{ width: 'auto', minWidth: 150 }}>
                  <option value="ALL">All Note Flags</option>
                  {flags.map(fl => (
                    <option key={fl.code} value={fl.code}>
                      ⚑ {fl.code}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </Frame>

          {tab === 'flags' ? (
            <Frame className="strong" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="kicker">Admin-Configurable CRM Note Flags</div>
              <form onSubmit={createFlag} style={{ display: 'grid', gridTemplateColumns: '140px 1fr 80px auto auto', gap: 8, alignItems: 'center' }}>
                <input className="input mono" placeholder="CODE" value={flagCode} onChange={e => setFlagCode(e.target.value)} required />
                <input className="input" placeholder="Flag Label (e.g. Escort Required)" value={flagLabel} onChange={e => setFlagLabel(e.target.value)} required />
                <input type="color" value={flagColor} onChange={e => setFlagColor(e.target.value)} style={{ width: '100%', height: 38, padding: 2 }} />
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                  <input type="checkbox" checked={flagPreVisit} onChange={e => setFlagPreVisit(e.target.checked)} />
                  Pre-Visit Alert
                </label>
                <button type="submit" className="btn btn-primary btn-sm">
                  Save Flag
                </button>
              </form>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {flags.map(fl => (
                  <div key={fl.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 12px', border: '1px solid var(--div2)' }}>
                    <span className="pill" style={{ background: fl.color || 'var(--acc)', color: '#fff' }}>
                      ⚑ {fl.code}
                    </span>
                    <strong style={{ flex: 1, fontSize: 13 }}>{fl.label}</strong>
                    {fl.is_pre_visit_alert ? <Pill kind="amber">Pre-Visit Alert</Pill> : <Pill kind="line">Standard</Pill>}
                  </div>
                ))}
              </div>
            </Frame>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {filtered.length === 0 && (
                <Frame style={{ padding: 20, color: 'var(--n6)', fontSize: 13 }}>
                  No CRM notes match the selected filters.
                </Frame>
              )}
              {filtered.map(n => (
                <Frame
                  key={n.id}
                  className={n.pin_for_next_visit ? 'strong' : ''}
                  style={{
                    padding: '14px 16px',
                    borderLeft: n.visibility === 'internal_admin_qc' ? '4px solid var(--bad)' : n.pin_for_next_visit ? '4px solid var(--acc)' : undefined,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      {n.pin_for_next_visit ? <Pill kind="acc">Pinned Pre-Visit</Pill> : null}
                      {n.visibility === 'internal_admin_qc' && <Pill kind="danger">Internal Admin/QC Only</Pill>}
                      {n.parent_note_id && <Pill kind="line">Linked Follow-Up</Pill>}
                      <Pill kind="neutral">{n.category.replace(/_/g, ' ')}</Pill>
                      <span className="kicker">{n.department}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn btn-sm" onClick={() => togglePin(n.id)}>
                        {n.pin_for_next_visit ? 'Unpin' : 'Pin for Next Visit'}
                      </button>
                      {n.follow_up_due_on && !n.follow_up_completed_at && (
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => completeFollowup(n.id)}>
                          Done ✓
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setReplyToNoteId(prev => (prev === n.id ? null : n.id))}
                      >
                        Reply
                      </button>
                    </div>
                  </div>

                  <div style={{ marginTop: 8 }}>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>{n.subject}</div>
                    <div className="sub" style={{ marginTop: 2 }}>
                      <Link href={`/members/${n.member_id}`} style={{ fontWeight: 600 }}>
                        {n.member_name}
                      </Link>
                      {n.site_name ? ` · ${n.site_name} (${n.jurisdiction})` : ' · Account-Wide'} · By {n.author_name} ·{' '}
                      <span className="mono">{n.activity_date}</span>
                      {n.follow_up_due_on && (
                        <span style={{ marginLeft: 8, color: n.follow_up_completed_at ? 'var(--ok)' : 'var(--warn7)' }}>
                          · Follow-up {n.follow_up_completed_at ? 'Completed' : `Due ${n.follow_up_due_on}`}
                        </span>
                      )}
                    </div>
                  </div>

                  <p style={{ margin: '10px 0 0', fontSize: 13.5, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{n.body}</p>

                  {(n.flags || []).length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                      {(n.flags || []).map((fc: string) => {
                        const meta = flagMap[fc];
                        return (
                          <span
                            key={fc}
                            className="pill"
                            style={{ background: meta?.color || 'var(--n7)', color: '#fff' }}
                          >
                            ⚑ {fc}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {(n.attachments || []).length > 0 && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--div2)' }}>
                      {n.attachments.map((att: any) => (
                        <a
                          key={att.id}
                          href={`/api/files/${att.stored_file_id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm"
                        >
                          📎 {att.display_name} ↗
                        </a>
                      ))}
                    </div>
                  )}

                  {replyToNoteId === n.id && (
                    <div style={{ marginTop: 12 }}>
                      <CrmNoteComposer
                        members={members}
                        flags={flags}
                        defaultMemberId={n.member_id}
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
          )}
        </div>

        <CrmNoteComposer
          members={members}
          flags={flags}
          canInternalNotes={canInternalNotes}
        />
      </div>
    </div>
  );
}
