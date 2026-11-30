'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

const CATEGORY_OPTIONS = [
  ['pre_visit_brief', 'Pre-Visit Briefing'],
  ['site_access_gate', 'Site Access / Gate / PPE Rules'],
  ['phone_call', 'Phone Call Log'],
  ['email', 'Email Correspondence'],
  ['physical_visit', 'Physical Site Visit Note'],
  ['virtual_meeting', 'Virtual / Teams Meeting'],
  ['qc_coaching', 'QC / Report Coaching'],
  ['risk_alert', 'Risk Alert (Cross-Dept)'],
  ['underwriting', 'Underwriting Coordination'],
  ['broker_touchpoint', 'Broker / Carrier Touchpoint'],
  ['historical_log', 'Backlogged / Historical Log'],
];

export default function CrmNoteComposer({
  members,
  flags,
  defaultMemberId = '',
  defaultSiteId = '',
  defaultVisitId = '',
  defaultJobId = '',
  parentNoteId = '',
  canInternalNotes = false,
  compact = false,
  onSaved,
}: {
  members: any[];
  flags: any[];
  defaultMemberId?: string;
  defaultSiteId?: string;
  defaultVisitId?: string;
  defaultJobId?: string;
  parentNoteId?: string;
  canInternalNotes?: boolean;
  compact?: boolean;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [memberId, setMemberId] = useState(defaultMemberId || members[0]?.id || '');
  const [siteId, setSiteId] = useState(defaultSiteId);
  const [category, setCategory] = useState(parentNoteId ? 'phone_call' : 'pre_visit_brief');
  const [department, setDepartment] = useState('Risk Management');
  const [visibility, setVisibility] = useState<'field_and_office' | 'internal_admin_qc'>('field_and_office');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [selectedFlags, setSelectedFlags] = useState<string[]>([]);
  const [pinForNextVisit, setPinForNextVisit] = useState(!parentNoteId);
  const [activityDate, setActivityDate] = useState(new Date().toISOString().slice(0, 16));
  const [followUpDueOn, setFollowUpDueOn] = useState('');

  // Single-step drag-and-drop file queue with editable file names
  const [stagedFiles, setStagedFiles] = useState<{ file: File; label: string }[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const selectedMember = members.find(m => m.id === memberId);
  const memberSites = selectedMember?.sites || [];

  function addFiles(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list).map(f => ({ file: f, label: f.name }));
    setStagedFiles(prev => [...prev, ...incoming]);
  }

  function toggleFlag(code: string) {
    setSelectedFlags(prev => (prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]));
  }

  async function submitNote(e: React.FormEvent) {
    e.preventDefault();
    if (!memberId || !subject.trim() || !body.trim()) return;
    setBusy(true);
    setStatus(null);

    const fd = new FormData();
    fd.append('action', 'create_note');
    fd.append('memberId', memberId);
    if (siteId) fd.append('siteId', siteId);
    if (defaultVisitId) fd.append('visitId', defaultVisitId);
    if (defaultJobId) fd.append('jobId', defaultJobId);
    if (parentNoteId) fd.append('parentNoteId', parentNoteId);
    fd.append('category', category);
    fd.append('department', department);
    fd.append('visibility', visibility);
    fd.append('subject', subject);
    fd.append('body', body);
    fd.append('flags', JSON.stringify(selectedFlags));
    fd.append('pinForNextVisit', pinForNextVisit ? '1' : '0');
    if (activityDate) fd.append('activityDate', activityDate);
    if (followUpDueOn) fd.append('followUpDueOn', followUpDueOn);
    fd.append('attachmentLabels', JSON.stringify(stagedFiles.map(sf => sf.label)));
    for (const sf of stagedFiles) {
      fd.append('files', sf.file);
    }

    const res = await fetch('/api/crm', { method: 'POST', body: fd });
    const data = await res.json();
    setBusy(false);

    if (!res.ok) {
      setStatus(data.error || 'Failed to save CRM note.');
      return;
    }

    setSubject('');
    setBody('');
    setSelectedFlags([]);
    setStagedFiles([]);
    setFollowUpDueOn('');
    setStatus(data.message || 'CRM note saved.');
    router.refresh();
    if (onSaved) onSaved();
  }

  return (
    <form onSubmit={submitNote} className="frame strong" style={{ padding: compact ? 14 : 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <div className="kicker">{parentNoteId ? 'Threaded Follow-Up Reply' : 'Single-Step CRM Note & Attachments'}</div>
          <h3 style={{ margin: '2px 0 0', font: '700 16px var(--fh)', textTransform: 'uppercase' }}>
            {parentNoteId ? 'Add Linked Follow-Up Note' : 'Attach Note / Pre-Visit Briefing to Member or Site'}
          </h3>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
          <input type="checkbox" checked={pinForNextVisit} onChange={e => setPinForNextVisit(e.target.checked)} />
          <span>Pin for Next Site Visit</span>
        </label>
      </div>

      {!defaultMemberId && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label className="field">
            <span>Member / Client</span>
            <select
              className="select"
              value={memberId}
              onChange={e => {
                setMemberId(e.target.value);
                setSiteId('');
              }}
              required
            >
              {members.map(m => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.city || '—'})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Specific Site (Optional)</span>
            <select className="select" value={siteId} onChange={e => setSiteId(e.target.value)}>
              <option value="">All Sites / Account-Wide</option>
              {memberSites.map((st: any) => (
                <option key={st.id} value={st.id}>
                  {st.name} ({st.jurisdiction})
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {defaultMemberId && memberSites.length > 0 && !defaultSiteId && (
        <label className="field">
          <span>Attach to Site (Optional)</span>
          <select className="select" value={siteId} onChange={e => setSiteId(e.target.value)}>
            <option value="">Account-Wide (All Sites)</option>
            {memberSites.map((st: any) => (
              <option key={st.id} value={st.id}>
                {st.name} ({st.jurisdiction})
              </option>
            ))}
          </select>
        </label>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: canInternalNotes ? '1fr 1fr 1fr' : '1fr 1fr', gap: 10 }}>
        <label className="field">
          <span>Category / Touchpoint</span>
          <select className="select" value={category} onChange={e => setCategory(e.target.value)}>
            {CATEGORY_OPTIONS.map(([val, lbl]) => (
              <option key={val} value={val}>
                {lbl}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Department</span>
          <select className="select" value={department} onChange={e => setDepartment(e.target.value)}>
            <option value="Risk Management">Risk Management</option>
            <option value="QC / Admin">QC / Admin</option>
            <option value="Underwriting">Underwriting</option>
            <option value="Leadership / Owner">Leadership / Owner</option>
          </select>
        </label>
        {canInternalNotes && (
          <label className="field">
            <span>Visibility Gate</span>
            <select
              className="select"
              value={visibility}
              onChange={e => setVisibility(e.target.value as 'field_and_office' | 'internal_admin_qc')}
            >
              <option value="field_and_office">Field &amp; Office (Visible on Route)</option>
              <option value="internal_admin_qc">Internal Admin / QC / UW Only</option>
            </select>
          </label>
        )}
      </div>

      <label className="field">
        <span>Subject / Headline</span>
        <input
          className="input"
          required
          value={subject}
          onChange={e => setSubject(e.target.value)}
          placeholder="e.g. Gate check-in protocol & prior ladder hazard verification"
        />
      </label>

      <label className="field">
        <span>Historical / Pre-Visit Note Body</span>
        <textarea
          className="input"
          rows={compact ? 3 : 4}
          required
          value={body}
          onChange={e => setBody(e.target.value)}
          placeholder="Document site conditions, gate contacts, QC instructions, or historical call notes..."
        />
      </label>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <label className="field">
          <span>Activity Date &amp; Time (Backdate Supported)</span>
          <input
            type="datetime-local"
            className="input mono"
            value={activityDate}
            onChange={e => setActivityDate(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Follow-Up Due Date (Optional)</span>
          <input
            type="date"
            className="input mono"
            value={followUpDueOn}
            onChange={e => setFollowUpDueOn(e.target.value)}
          />
        </label>
      </div>

      {flags.length > 0 && (
        <div>
          <div className="kicker" style={{ marginBottom: 6 }}>
            Note Flags (Multi-Select)
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {flags.map(fl => {
              const active = selectedFlags.includes(fl.code);
              return (
                <button
                  key={fl.code}
                  type="button"
                  onClick={() => toggleFlag(fl.code)}
                  className="btn btn-sm"
                  style={{
                    height: 26,
                    fontSize: 11,
                    borderColor: active ? fl.color || 'var(--acc)' : 'var(--div)',
                    background: active ? fl.color || 'var(--acc)' : '#fff',
                    color: active ? '#fff' : 'var(--ink)',
                  }}
                >
                  ⚑ {fl.code} — {fl.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Single-step Drag & Drop File Upload */}
      <div
        onDragOver={e => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        style={{
          border: `1.5px dashed ${dragging ? 'var(--acc)' : 'var(--n4)'}`,
          background: dragging ? 'var(--a1)' : 'var(--bg-soft)',
          padding: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: 12, color: 'var(--n7)' }}>
            Drag &amp; drop PNG, JPEG, WebP, or PDF attachments here (saved in the same single step)
          </span>
          <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
            + Attach File
            <input
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,application/pdf"
              style={{ display: 'none' }}
              onChange={e => addFiles(e.target.files)}
            />
          </label>
        </div>

        {stagedFiles.map((sf, idx) => (
          <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 8, alignItems: 'center' }}>
            <input
              className="input"
              style={{ height: 30, fontSize: 12 }}
              value={sf.label}
              onChange={e =>
                setStagedFiles(prev => prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)))
              }
              title="Edit attachment display name"
            />
            <span className="mono muted" style={{ fontSize: 11 }}>
              {Math.max(1, Math.round(sf.file.size / 1024))} KB
            </span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ height: 30 }}
              onClick={() => setStagedFiles(prev => prev.filter((_, i) => i !== idx))}
            >
              Remove
            </button>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 12, color: status?.includes('Failed') ? 'var(--bad)' : 'var(--ok)' }}>{status}</span>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving Note & Files...' : parentNoteId ? 'Post Reply Note' : 'Save CRM Note'}
        </button>
      </div>
    </form>
  );
}
