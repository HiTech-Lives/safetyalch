import Link from 'next/link';
import { PageHeader, Pill, SearchForm } from '@/components/ui';
import { getSession } from '@/lib/session';
import { listInspections } from '@/lib/queries';
import { fmtShort, shortName } from '@/lib/format';

export default async function InspectionsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = '' } = await searchParams;
  const s = await getSession();
  const rows = await listInspections(s, q);
  return (
    <>
      <PageHeader title="Inspections" subtitle="Submitted inspections are read only and kept for 7 years">
        <SearchForm defaultValue={q} />
        <Link href="/field" className="btn btn-primary btn-sm">+ Launch Field App</Link>
      </PageHeader>
      <div className="content">
        <div className="tbl-wrap">
          <table className="tbl" style={{ minWidth: 860 }}>
            <thead><tr><th>Date</th><th>Member · site</th><th>Form</th><th>Consultant</th><th>Unsafe</th><th>Recs</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map(i => {
                const qc = i.effective_qc_status || (i.submitted_at ? 'approved' : 'draft');
                const done = qc === 'approved', baseline = i.scale === 'maturity';
                const href = '/inspections/' + i.id;
                return (
                  <tr key={i.id} className="click">
                    <td><Link href={href} style={{ display: 'block', font: '600 11px var(--mono)', color: 'var(--ink)' }}>{fmtShort(i.started_at)}</Link></td>
                    <td><Link href={href} style={{ display: 'block', color: 'var(--ink)', fontWeight: 500 }}>{i.member}<span className="sub">{i.site} · {i.jurisdiction}</span></Link></td>
                    <td><Link href={href} style={{ display: 'block', color: 'var(--ink)' }}><span className="code" style={{ marginRight: 6 }}>{i.form_code}</span>{i.form_name}</Link></td>
                    <td><Link href={href} style={{ display: 'block', color: 'var(--ink)' }}>{shortName(i.consultant)}</Link></td>
                    <td className="num"><Link href={href} style={{ display: 'block', color: 'var(--ink)' }}>{!baseline && (done || qc === 'in_qc' || qc === 'sent_back') ? i.unsafe : '—'}</Link></td>
                    <td className="num"><Link href={href} style={{ display: 'block', color: 'var(--ink)' }}>{!baseline && (done || qc === 'in_qc' || qc === 'sent_back') ? i.recs : '—'}</Link></td>
                    <td>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {qc === 'approved' && <Link href={href}><Pill kind="submitted">Approved &amp; Locked</Pill></Link>}
                        {qc === 'in_qc' && (
                          <>
                            <Link href={href}><Pill kind="amber">In QC Review</Pill></Link>
                            {s.permissions.has('team:qc.approve') && (
                              <Link href={href} className="btn btn-primary btn-sm">Review QC →</Link>
                            )}
                          </>
                        )}
                        {qc === 'sent_back' && (
                          <>
                            <Link href={href}><Pill kind="overdue">Sent Back</Pill></Link>
                            <Link href={'/field/' + i.id} className="btn btn-sm">Fix &amp; Resubmit →</Link>
                          </>
                        )}
                        {qc === 'draft' && (
                          <>
                            <Link href={href}><Pill kind="in_progress">In progress</Pill></Link>
                            <Link href={'/field/' + i.id} className="btn btn-sm">Resume →</Link>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
