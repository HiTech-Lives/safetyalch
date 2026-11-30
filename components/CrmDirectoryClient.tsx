'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Frame, Pill } from './ui';

function safeCsv(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  const neutralized = /^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export default function CrmDirectoryClient({
  directory,
  canManageCrm,
}: {
  directory: { members: any[]; contacts: any[]; sources: any[]; referrals: any[] };
  canManageCrm: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<'contacts' | 'brokers' | 'sources' | 'accounts'>('contacts');
  const [search, setSearch] = useState('');

  // Upsert Contact form
  const [contactId, setContactId] = useState<string | null>(null);
  const [memberId, setMemberId] = useState<string>(directory.members[0]?.id || '');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const q = search.trim().toLowerCase();

  const filteredContacts = useMemo(
    () =>
      directory.contacts.filter(c => {
        if (!q) return true;
        return `${c.name} ${c.email} ${c.title || ''} ${c.member_name} ${(c.tags || []).join(' ')}`
          .toLowerCase()
          .includes(q);
      }),
    [directory.contacts, q]
  );

  const filteredReferrals = useMemo(
    () =>
      directory.referrals.filter(r => {
        if (!q) return true;
        return `${r.name} ${r.contact_name || ''} ${r.contact_email || ''} ${r.source_name || ''}`
          .toLowerCase()
          .includes(q);
      }),
    [directory.referrals, q]
  );

  const filteredSources = useMemo(
    () =>
      directory.sources.filter(s => {
        if (!q) return true;
        return `${s.name} ${s.source_type} ${s.contact_name || ''} ${s.contact_email || ''}`
          .toLowerCase()
          .includes(q);
      }),
    [directory.sources, q]
  );

  const filteredMembers = useMemo(
    () =>
      directory.members.filter(m => {
        if (!q) return true;
        return `${m.name} ${m.industry || ''} ${m.city || ''} ${m.broker_firm || ''} ${m.contact || ''}`
          .toLowerCase()
          .includes(q);
      }),
    [directory.members, q]
  );

  function loadContact(c: any) {
    setContactId(c.id);
    setMemberId(c.member_id);
    setName(c.name || '');
    setEmail(c.email || '');
    setPhone(c.phone || '');
    setTitle(c.title || '');
    setTags((c.tags || []).join(', '));
    setIsPrimary(Boolean(c.is_primary));
  }

  function resetForm() {
    setContactId(null);
    setName('');
    setEmail('');
    setPhone('');
    setTitle('');
    setTags('');
    setIsPrimary(false);
  }

  async function saveContact(e: React.FormEvent) {
    e.preventDefault();
    if (!memberId || !name.trim() || !email.trim()) return;
    setBusy(true);
    setMsg(null);
    const res = await fetch('/api/crm', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert_contact',
        memberId,
        contactId,
        name,
        email,
        phone,
        title,
        tags,
        isPrimary,
      }),
    });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) {
      setMsg(d.error || 'Could not save contact.');
      return;
    }
    setMsg(d.message || 'Saved contact.');
    resetForm();
    router.refresh();
  }

  function exportCsv() {
    const lines = [
      ['Type', 'Account / Organization', 'Contact Name', 'Title / Role', 'Email', 'Phone', 'Tags'].map(safeCsv).join(','),
      ...filteredContacts.map(c =>
        ['Member Contact', c.member_name, c.name, c.title || '', c.email, c.phone || '', (c.tags || []).join('; ')]
          .map(safeCsv)
          .join(',')
      ),
      ...filteredReferrals.map(r =>
        ['Broker / Referral', r.name, r.contact_name || '', r.source_name || '', r.contact_email || '', r.contact_phone || '', 'Broker']
          .map(safeCsv)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `crm-directory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div className="tabs">
          <button type="button" className={'tab ' + (tab === 'contacts' ? 'on' : '')} onClick={() => setTab('contacts')}>
            Member Contacts ({filteredContacts.length})
          </button>
          <button type="button" className={'tab ' + (tab === 'brokers' ? 'on' : '')} onClick={() => setTab('brokers')}>
            Brokers &amp; Agencies ({filteredReferrals.length})
          </button>
          <button type="button" className={'tab ' + (tab === 'sources' ? 'on' : '')} onClick={() => setTab('sources')}>
            Carriers &amp; Sources ({filteredSources.length})
          </button>
          <button type="button" className={'tab ' + (tab === 'accounts' ? 'on' : '')} onClick={() => setTab('accounts')}>
            All Accounts ({filteredMembers.length})
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            className="input"
            placeholder="Search contacts, brokers, emails, tags..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: 280 }}
          />
          <button type="button" className="btn btn-sm" onClick={exportCsv}>
            Export Safe CSV ↓
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: canManageCrm ? 'minmax(0,1.4fr) minmax(300px,0.8fr)' : '1fr', gap: 16, alignItems: 'start' }}>
        <Frame>
          {tab === 'contacts' && (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Contact</th>
                    <th>Member Account</th>
                    <th>Email / Phone</th>
                    <th>Tags</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredContacts.map(c => (
                    <tr key={c.id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>
                          {c.name} {c.is_primary ? <Pill kind="acc">Primary</Pill> : null}
                        </div>
                        <div className="sub">{c.title || '—'}</div>
                      </td>
                      <td>
                        <Link href={`/members/${c.member_id}`} style={{ fontWeight: 600 }}>
                          {c.member_name} →
                        </Link>
                        {c.group_code && <div className="sub">{c.group_code} · {c.member_city}</div>}
                      </td>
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
                          <button type="button" className="btn btn-sm" onClick={() => loadContact(c)}>
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredContacts.length === 0 && (
                    <tr><td colSpan={5} className="muted">No contacts match your filter.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'brokers' && (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Broker / Referral Firm</th><th>Linked Carrier / Source</th><th>Primary Broker Contact</th><th>Email / Phone</th></tr>
                </thead>
                <tbody>
                  {filteredReferrals.map(r => (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 700 }}>{r.name}</td>
                      <td>{r.source_name || 'Independent'} {r.source_type ? `(${r.source_type})` : ''}</td>
                      <td>{r.contact_name || '—'}</td>
                      <td style={{ fontSize: 12.5 }}>
                        <div>{r.contact_email || '—'}</div>
                        {r.contact_phone && <div className="muted">{r.contact_phone}</div>}
                      </td>
                    </tr>
                  ))}
                  {filteredReferrals.length === 0 && (
                    <tr><td colSpan={4} className="muted">No brokers or referral sources match.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'sources' && (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Source / Carrier / Pool</th><th>Type</th><th>Lead Representative</th><th>Email</th></tr>
                </thead>
                <tbody>
                  {filteredSources.map(s => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 700 }}>{s.name}</td>
                      <td><Pill kind="acc">{s.source_type}</Pill></td>
                      <td>{s.contact_name || '—'}</td>
                      <td>{s.contact_email || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'accounts' && (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Member Account</th><th>Group / Tier</th><th>Broker / UW</th><th>Primary Contact</th><th>Open Recs</th></tr>
                </thead>
                <tbody>
                  {filteredMembers.map(m => (
                    <tr key={m.id}>
                      <td>
                        <Link href={`/members/${m.id}`} style={{ fontWeight: 700 }}>{m.name} →</Link>
                        <div className="sub">{m.industry} · {m.city}</div>
                      </td>
                      <td>
                        {m.group_code && <Pill kind="line">{m.group_code}</Pill>}{' '}
                        {m.watch_tier && <Pill kind="amber">{m.watch_tier}</Pill>}
                      </td>
                      <td style={{ fontSize: 12.5 }}>{m.broker_firm || 'Direct'}</td>
                      <td style={{ fontSize: 12.5 }}>{m.contact || '—'}</td>
                      <td className="mono">{m.open}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Frame>

        {canManageCrm && (
          <Frame>
            <div className="panel-head">
              <h2>{contactId ? 'Edit Member Contact' : 'Add Member Contact'}</h2>
              {contactId && (
                <button type="button" className="btn btn-sm" onClick={resetForm}>Clear</button>
              )}
            </div>
            <form onSubmit={saveContact} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="field">
                <span>Member Account *</span>
                <select className="select" value={memberId} onChange={e => setMemberId(e.target.value)} required>
                  {directory.members.map(m => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Contact Name *</span>
                <input className="input" value={name} onChange={e => setName(e.target.value)} required />
              </label>
              <label className="field">
                <span>Email *</span>
                <input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
              </label>
              <label className="field">
                <span>Phone</span>
                <input className="input" value={phone} onChange={e => setPhone(e.target.value)} />
              </label>
              <label className="field">
                <span>Title</span>
                <input className="input" placeholder="Safety Director, Risk Manager..." value={title} onChange={e => setTitle(e.target.value)} />
              </label>
              <label className="field">
                <span>Role Tags (comma-separated)</span>
                <input className="input" placeholder="SafetyLead, OSHA300A, Billing" value={tags} onChange={e => setTags(e.target.value)} />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={isPrimary} onChange={e => setIsPrimary(e.target.checked)} />
                <span>Mark as primary account contact</span>
              </label>
              {msg && <div style={{ fontSize: 12.5, color: 'var(--ok)' }}>{msg}</div>}
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving...' : contactId ? 'Update Contact' : 'Add Contact'}
              </button>
            </form>
          </Frame>
        )}
      </div>
    </div>
  );
}
