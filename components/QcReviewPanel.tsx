'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Pill } from './ui';
import { fmtDate } from '@/lib/format';

export type QcPanelEvent = {
  id: number | string;
  action: string;
  note: string | null;
  actor_name: string;
  actor_role?: string;
  created_at: string;
};

const ACTION_LABEL: Record<string, string> = {
  submitted_for_qc: 'Submitted for QC',
  resubmitted_for_qc: 'Resubmitted for QC',
  recalled_to_draft: 'Recalled to Draft',
  sent_back: 'Sent Back for Revisions',
  approved: 'QC Approved & Released',
};

const STATUS_BADGE: Record<string, { kind: string; label: string }> = {
  draft: { kind: 'line', label: 'Draft' },
  submitted: { kind: 'amber', label: 'Submitted' },
  in_qc: { kind: 'amber', label: 'In QC Review' },
  sent_back: { kind: 'overdue', label: 'Sent Back — Fix Required' },
  approved: { kind: 'verified', label: 'QC Approved & Locked' },
  delivered: { kind: 'verified', label: 'QC Approved & Delivered' },
};

export default function QcReviewPanel({
  entityType,
  entityId,
  qcStatus,
  qcNotes,
  qcReviewerName,
  qcReviewedAt,
  canApproveQc,
  canExecute,
  editHref,
  events = [],
  compact = false,
}: {
  entityType: 'inspection' | 'quick_report';
  entityId: string;
  qcStatus: 'draft' | 'submitted' | 'in_qc' | 'sent_back' | 'approved' | 'delivered';
  qcNotes?: string | null;
  qcReviewerName?: string | null;
  qcReviewedAt?: string | null;
  canApproveQc: boolean;
  canExecute: boolean;
  editHref?: string;
  events?: QcPanelEvent[];
  compact?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sendBackOpen, setSendBackOpen] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [approveNote, setApproveNote] = useState('');
  const [showHistory, setShowHistory] = useState(events.length > 0 && qcStatus === 'sent_back');

  const badge = STATUS_BADGE[qcStatus] || STATUS_BADGE.draft;
  const isFinal = qcStatus === 'approved' || qcStatus === 'delivered';
  const apiEndpoint = entityType === 'inspection' ? '/api/field' : '/api/quick-reports';
  const idField = entityType === 'inspection' ? { inspectionId: entityId } : { id: entityId };

  async function runAction(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setErr(null);
    setToast(null);
    try {
      const res = await fetch(apiEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, ...idField, ...extra }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(body.error || 'QC action failed.');
        return;
      }
      setToast(body.message || 'QC status updated.');
      setSendBackOpen(false);
      setNoteInput('');
      setApproveNote('');
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Network error updating QC status.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={`frame no-print ${qcStatus === 'sent_back' ? '' : qcStatus === 'in_qc' ? 'warn' : ''}`}
      style={{
        padding: compact ? '12px 14px' : '16px 18px',
        borderLeft:
          qcStatus === 'sent_back'
            ? '4px solid var(--bad)'
            : qcStatus === 'in_qc'
            ? '4px solid var(--warn)'
            : isFinal
            ? '4px solid var(--ok)'
            : undefined,
        background:
          qcStatus === 'sent_back'
            ? 'var(--bad1)'
            : qcStatus === 'in_qc'
            ? 'var(--warn1)'
            : '#fff',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="kicker">Quality Control</span>
          <Pill kind={badge.kind}>{badge.label}</Pill>
          {qcReviewerName && (
            <span className="sub" style={{ margin: 0 }}>
              Last reviewed by <strong>{qcReviewerName}</strong>
              {qcReviewedAt ? ` · ${fmtDate(qcReviewedAt)}` : ''}
            </span>
          )}
        </div>
        {events.length > 0 && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowHistory(v => !v)}
          >
            {showHistory ? 'Hide' : 'Show'} QC History ({events.length})
          </button>
        )}
      </div>

      {qcNotes && (
        <div
          style={{
            padding: '10px 12px',
            background: '#fff',
            border: `1px solid ${qcStatus === 'sent_back' ? 'var(--bad)' : 'var(--div)'}`,
            borderRadius: 6,
            fontSize: 13,
            lineHeight: 1.5,
          }}
        >
          <div className="kicker" style={{ color: qcStatus === 'sent_back' ? 'var(--bad)' : 'var(--n6)', marginBottom: 4 }}>
            {qcStatus === 'sent_back' ? 'Revision Feedback from QC Reviewer' : 'Latest QC Reviewer Note'}
          </div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{qcNotes}</div>
        </div>
      )}

      {err && <div className="banner warn" style={{ padding: '8px 12px', fontSize: 12.5 }}>{err}</div>}
      {toast && <div className="banner dashed" style={{ padding: '8px 12px', fontSize: 12.5, color: 'var(--ok)', borderColor: 'var(--ok)' }}>{toast}</div>}

      {/* Draft or Sent Back controls */}
      {(qcStatus === 'draft' || qcStatus === 'sent_back' || qcStatus === 'submitted') && !isFinal && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {editHref && canExecute && (
            <Link href={editHref} className="btn btn-sm">
              {qcStatus === 'sent_back' ? 'Fix & Edit Report →' : 'Continue Editing →'}
            </Link>
          )}
          {entityType === 'inspection' && canExecute && (
            <>
              <input
                className="input"
                value={noteInput}
                onChange={e => setNoteInput(e.target.value)}
                placeholder={qcStatus === 'sent_back' ? 'Optional note on what you fixed for QC…' : 'Optional note for QC reviewer…'}
                style={{ flex: '1 1 220px', height: 32, fontSize: 12.5 }}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => runAction('submit_for_qc', { note: noteInput })}
              >
                {busy ? 'Submitting…' : qcStatus === 'sent_back' ? 'Resubmit for QC Review →' : 'Submit for QC Review →'}
              </button>
            </>
          )}
          {canApproveQc && entityType === 'inspection' && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => runAction('qc_approve', { note: approveNote || undefined })}
            >
              Approve QC &amp; Lock (7-Yr)
            </button>
          )}
        </div>
      )}

      {/* In QC controls */}
      {qcStatus === 'in_qc' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {canApproveQc ? (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <input
                  className="input"
                  value={approveNote}
                  onChange={e => setApproveNote(e.target.value)}
                  placeholder="Optional approval note…"
                  style={{ flex: '1 1 220px', height: 32, fontSize: 12.5 }}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => runAction('qc_approve', { note: approveNote || undefined })}
                >
                  {busy
                    ? 'Approving…'
                    : entityType === 'inspection'
                    ? 'Approve QC & Release Report ✓'
                    : 'Approve QC & Mark Delivered ✓'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ color: 'var(--bad)', borderColor: 'var(--bad)' }}
                  disabled={busy}
                  onClick={() => setSendBackOpen(v => !v)}
                >
                  Send Back to Consultant ↩
                </button>
              </div>
              {sendBackOpen && (
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    if (!noteInput.trim()) return;
                    runAction('qc_send_back', { note: noteInput });
                  }}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    padding: 12,
                    background: '#fff',
                    border: '1px solid var(--bad)',
                    borderRadius: 6,
                  }}
                >
                  <label className="field">
                    <span style={{ color: 'var(--bad)' }}>Required Revision Feedback for Consultant</span>
                    <textarea
                      className="input"
                      rows={3}
                      required
                      value={noteInput}
                      onChange={e => setNoteInput(e.target.value)}
                      placeholder="List the exact items, wording, photos, or citations the consultant needs to fix before resubmitting to QC…"
                    />
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="submit"
                      className="btn btn-sm"
                      style={{ background: 'var(--bad)', borderColor: 'var(--bad)', color: '#fff' }}
                      disabled={busy || !noteInput.trim()}
                    >
                      Confirm Send Back to Consultant
                    </button>
                    <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setSendBackOpen(false)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 13 }}>
                This report is locked while awaiting QC approval. You can recall it to draft if you need to make changes before review.
              </span>
              {entityType === 'inspection' && canExecute && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => runAction('recall_from_qc')}
                >
                  Recall to Draft
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* QC Round History Timeline */}
      {showHistory && events.length > 0 && (
        <div style={{ borderTop: '1px solid var(--div)', paddingTop: 10 }}>
          <div className="kicker" style={{ marginBottom: 8 }}>QC Review Trail (Append-Only)</div>
          <div className="timeline">
            {events.map(ev => (
              <div key={ev.id}>
                <div className="kicker">
                  {ACTION_LABEL[ev.action] || ev.action} · {ev.actor_name} · {fmtDate(ev.created_at)}
                </div>
                {ev.note && <div style={{ marginTop: 2, whiteSpace: 'pre-wrap' }}>{ev.note}</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
