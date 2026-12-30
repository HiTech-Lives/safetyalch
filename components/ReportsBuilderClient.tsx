'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Frame, Pill } from './ui';
import {
  REPORT_PRESETS,
  REPORT_SUBJECTS,
  ReportFilterSpec,
  ReportQuerySpec,
  ReportSubjectKey,
  getVisibleColumnsForSubject,
} from '@/lib/report-catalog';
import type { ExecutedReportResult, PivotSummaryRow } from '@/lib/report-engine';
import { escapePrintHtml, printHtmlDocument } from '@/lib/print-pdf';

const STACK_COLORS = ['#4b2454', '#1f4f6e', '#2d6a4f', '#9a5b13', '#8b2635', '#5b5652'];

function formatCellValue(val: unknown, type: string): string {
  if (val === null || val === undefined || val === '') return '—';
  if (type === 'currency_dollars') {
    const num = Number(val);
    return Number.isFinite(num)
      ? num.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
      : String(val);
  }
  if (type === 'hours') {
    const num = Number(val);
    return Number.isFinite(num) ? `${num.toFixed(1)}h` : String(val);
  }
  return String(val);
}

export default function ReportsBuilderClient({
  initialResult,
  savedPresets,
  members,
  groups,
  consultants,
  jurisdictions,
  canViewFees,
  canCustomBuilder,
  canShareReports,
  tenantName = 'The Safety Alchemist',
  tenantLogo = '/brand/logo.png',
  tenantAccent = '#12322A',
}: {
  initialResult: ExecutedReportResult;
  savedPresets: any[];
  members: any[];
  groups: any[];
  consultants: any[];
  jurisdictions: string[];
  canViewFees: boolean;
  canCustomBuilder: boolean;
  canShareReports: boolean;
  tenantName?: string;
  tenantLogo?: string;
  tenantAccent?: string;
}) {
  const router = useRouter();
  const initialPreset = REPORT_PRESETS[0];

  const [reportTitle, setReportTitle] = useState(initialPreset.name);
  const [spec, setSpec] = useState<ReportQuerySpec>(initialPreset.spec);
  const [result, setResult] = useState<ExecutedReportResult>(initialResult);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Save Preset drawer/form state
  const [saveName, setSaveName] = useState('');
  const [saveDesc, setSaveDesc] = useState('');
  const [saveShared, setSaveShared] = useState(false);

  const canAdminAudit = result.meta?.canAdminAudit ?? false;
  const availableColumns = useMemo(
    () => getVisibleColumnsForSubject(spec.subject, canViewFees, canAdminAudit),
    [spec.subject, canViewFees, canAdminAudit]
  );
  const groupableColumns = useMemo(() => availableColumns.filter(c => c.groupable), [availableColumns]);
  const metricColumns = useMemo(() => availableColumns.filter(c => c.aggregatable), [availableColumns]);
  const subjectMeta = REPORT_SUBJECTS[spec.subject];

  async function runQuery(nextSpec: ReportQuerySpec, presetId?: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'run_report',
          spec: presetId ? { presetId } : { ...nextSpec, isCustomBuilder: canCustomBuilder },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not execute report query.');
        return;
      }
      setResult(data.result);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Network error running report.');
    } finally {
      setBusy(false);
    }
  }

  function applyPreset(presetSpec: ReportQuerySpec, name: string, presetId?: string) {
    setSpec(presetSpec);
    setReportTitle(name);
    runQuery(presetSpec, presetId);
  }

  function changeSubject(nextSubj: ReportSubjectKey) {
    const meta = REPORT_SUBJECTS[nextSubj];
    const allowed = new Set(getVisibleColumnsForSubject(nextSubj, canViewFees, canAdminAudit).map(c => c.key));
    const nextSpec: ReportQuerySpec = {
      subject: nextSubj,
      columns: meta.defaultColumns.filter(k => allowed.has(k)),
      filters: {},
      groupByPrimary: allowed.has(meta.defaultGroupBy) ? meta.defaultGroupBy : '',
      groupBySecondary: '',
      metricField: allowed.has(meta.defaultMetricField) ? meta.defaultMetricField : '',
      metricAgg: meta.defaultMetricAgg,
      chartMode: 'bar',
    };
    setSpec(nextSpec);
    setReportTitle(meta.label);
    runQuery(nextSpec);
  }

  function toggleColumn(colKey: string) {
    setSpec(prev => {
      const exists = prev.columns.includes(colKey);
      const nextCols = exists ? prev.columns.filter(c => c !== colKey) : [...prev.columns, colKey];
      return { ...prev, columns: nextCols.length ? nextCols : prev.columns };
    });
  }

  function updateFilter<K extends keyof ReportFilterSpec>(key: K, value: ReportFilterSpec[K]) {
    setSpec(prev => ({
      ...prev,
      filters: { ...prev.filters, [key]: value },
    }));
  }

  async function downloadFile(action: 'export_csv' | 'export_excel', ext: 'csv' | 'xls') {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action,
          spec: { ...spec, isCustomBuilder: canCustomBuilder },
          filename: reportTitle,
          title: reportTitle,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        setErrorMsg(d.error || `Export ${ext} failed.`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = reportTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';
      a.download = `${slug}-${new Date().toISOString().slice(0, 10)}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  }

  async function saveCurrentPreset(e: React.FormEvent) {
    e.preventDefault();
    if (!saveName.trim()) return;
    setBusy(true);
    setToast(null);
    setErrorMsg(null);
    const res = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'save_preset',
        name: saveName,
        description: saveDesc,
        spec,
        isShared: saveShared,
      }),
    });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(d.error || 'Could not save preset.');
      return;
    }
    setToast(d.message || 'Preset saved.');
    setSaveName('');
    setSaveDesc('');
    router.refresh();
  }

  async function deleteSavedPreset(presetId: string) {
    await fetch('/api/reports', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'delete_preset', presetId }),
    });
    router.refresh();
  }

  // Group summary rows for Bar / 100% Stacked Bar visualizations
  const chartData = useMemo(() => {
    const map = new Map<string, { group: string; segments: { label: string; value: number }[]; total: number }>();
    for (const sr of result.summaryRows) {
      const val = result.metricAgg === 'count' ? sr.count : sr.sum;
      const existing = map.get(sr.groupPrimary) || { group: sr.groupPrimary, segments: [], total: 0 };
      existing.segments.push({ label: sr.groupSecondary || 'Total', value: val });
      existing.total += val;
      map.set(sr.groupPrimary, existing);
    }
    const items = Array.from(map.values()).slice(0, 14);
    const maxVal = Math.max(1, ...items.map(i => i.total));
    return { items, maxVal };
  }, [result.summaryRows, result.metricAgg]);

  function handlePrintReportPdf() {
    const activeFilters: string[] = [];
    if (spec.filters.search) activeFilters.push(`Search: "${spec.filters.search}"`);
    if (spec.filters.dateFrom) activeFilters.push(`From: ${spec.filters.dateFrom}`);
    if (spec.filters.dateTo) activeFilters.push(`To: ${spec.filters.dateTo}`);
    if (spec.filters.memberIds?.length) activeFilters.push(`Member filter active`);
    if (spec.filters.groupIds?.length) activeFilters.push(`Group filter active`);
    if (spec.filters.jurisdictions?.length) activeFilters.push(`Jurisdiction: ${spec.filters.jurisdictions.join(', ')}`);
    if (spec.filters.watchTiers?.length) activeFilters.push(`Watch Tier: ${spec.filters.watchTiers.join(', ')}`);

    const chartHtml =
      spec.chartMode !== 'none' && chartData.items.length > 0
        ? `<section class="pdf-section">
             <h2>Visual Breakdown (${spec.chartMode === 'stacked' ? '100% Stacked Bar' : 'Horizontal Bar'})</h2>
             <div class="pdf-chart">
               ${chartData.items
                 .map(item => {
                   const bar =
                     spec.chartMode === 'stacked'
                       ? item.segments
                           .map((seg, i) => {
                             const pct = item.total > 0 ? (seg.value / item.total) * 100 : 0;
                             return `<div style="width:${pct}%;background:${STACK_COLORS[i % STACK_COLORS.length]};height:100%" title="${escapePrintHtml(seg.label)}: ${seg.value}"></div>`;
                           })
                           .join('')
                       : `<div style="width:${Math.min(100, (item.total / chartData.maxVal) * 100)}%;background:${escapePrintHtml(tenantAccent)};height:100%"></div>`;
                   return `<div class="pdf-bar-row">
                     <div class="pdf-bar-label"><strong>${escapePrintHtml(item.group)}</strong><span class="mono">${Math.round(item.total * 100) / 100}</span></div>
                     <div class="pdf-bar-track">${bar}</div>
                   </div>`;
                 })
                 .join('')}
             </div>
           </section>`
        : '';

    const pivotHtml = result.summaryRows.length
      ? `<section class="pdf-section">
           <h2>Pivot Summary</h2>
           <table>
             <thead>
               <tr>
                 <th>Group</th>
                 ${result.groupBySecondary ? '<th>Sub-Group</th>' : ''}
                 <th>Count</th>
                 <th>Sum</th>
                 <th>Avg</th>
                 <th>% Share</th>
               </tr>
             </thead>
             <tbody>
               ${result.summaryRows
                 .map(
                   sr => `<tr>
                     <td><strong>${escapePrintHtml(sr.groupPrimary)}</strong></td>
                     ${result.groupBySecondary ? `<td>${escapePrintHtml(sr.groupSecondary || '—')}</td>` : ''}
                     <td class="mono">${sr.count}</td>
                     <td class="mono">${sr.sum}</td>
                     <td class="mono">${sr.avg}</td>
                     <td class="mono">${sr.pctOfTotal}%</td>
                   </tr>`
                 )
                 .join('')}
             </tbody>
           </table>
         </section>`
      : '';

    const recordsHtml = `<section class="pdf-section">
      <h2>Underlying Records (${result.rows.length})</h2>
      <table>
        <thead>
          <tr>${result.columns.map(col => `<th>${escapePrintHtml(col.label)}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${
            result.rows.length
              ? result.rows
                  .map(
                    row =>
                      `<tr>${result.columns
                        .map(
                          col =>
                            `<td${col.type !== 'string' ? ' class="mono"' : ''}>${escapePrintHtml(
                              formatCellValue(row[col.key], col.type)
                            )}</td>`
                        )
                        .join('')}</tr>`
                  )
                  .join('')
              : `<tr><td colspan="${Math.max(1, result.columns.length)}">No records match the active filter combination.</td></tr>`
          }
        </tbody>
      </table>
    </section>`;

    const logoUrl = tenantLogo.startsWith('http')
      ? tenantLogo
      : `${window.location.origin}${tenantLogo.startsWith('/') ? '' : '/'}${tenantLogo}`;

    const htmlBody = `
      <header class="pdf-header">
        <div class="pdf-brand">
          <img src="${escapePrintHtml(logoUrl)}" alt="${escapePrintHtml(tenantName)}" />
          <div>
            <div class="pdf-kicker">${escapePrintHtml(tenantName)} · Analytics Report</div>
            <h1 class="pdf-title">${escapePrintHtml(reportTitle || result.subjectLabel)}</h1>
            <div class="pdf-kicker" style="margin-top:2px;">Subject: ${escapePrintHtml(result.subjectLabel)}${activeFilters.length ? ' · ' + escapePrintHtml(activeFilters.join(' | ')) : ''}</div>
          </div>
        </div>
        <div class="pdf-meta">
          <span class="pdf-badge">${canViewFees ? 'Fees Visible' : 'Hours-Only Redacted'}</span><br />
          Generated: ${escapePrintHtml(new Date(result.meta.generatedAt).toLocaleDateString('en-US'))}<br />
          Matching Rows: ${result.totals.rowCount}
        </div>
      </header>
      <div class="pdf-kpis">
        <div class="pdf-kpi"><div class="pdf-kicker">Matching Records</div><div class="pdf-kpi-val">${result.totals.rowCount}</div></div>
        <div class="pdf-kpi"><div class="pdf-kicker">Metric Sum</div><div class="pdf-kpi-val">${result.totals.metricSum}</div></div>
        <div class="pdf-kpi"><div class="pdf-kicker">Metric Average</div><div class="pdf-kpi-val">${result.totals.metricAvg}</div></div>
      </div>
      ${chartHtml}
      ${pivotHtml}
      ${recordsHtml}
    `;

    printHtmlDocument({
      title: `${tenantName} — ${reportTitle || result.subjectLabel}`,
      filename: `${reportTitle || result.subjectLabel}-${new Date().toISOString().slice(0, 10)}`,
      orientation: result.columns.length > 6 ? 'landscape' : 'portrait',
      accentColor: tenantAccent,
      htmlBody,
    });
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Print-only header in case user hits Ctrl+P directly */}
      <div className="print-only" style={{ borderBottom: '3px solid var(--acc)', paddingBottom: 10, marginBottom: 8 }}>
        <div className="kicker">{tenantName} · Analytics Report</div>
        <h1 style={{ margin: '2px 0 0', font: '800 20px var(--fh)', color: 'var(--ink-heading)' }}>{reportTitle || result.subjectLabel}</h1>
        <div className="sub">Subject: {result.subjectLabel} · {result.totals.rowCount} matching rows · {canViewFees ? 'Monetary Fees Visible' : 'Monetary Fees Redacted'}</div>
      </div>

      {/* Security / Redaction & Export Banner */}
      <Frame className="strong no-print">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: 1 }}>
            <input
              className="input"
              value={reportTitle}
              onChange={e => setReportTitle(e.target.value)}
              placeholder="Custom Report Title (for Export / Print PDF)..."
              style={{ maxWidth: 360, fontWeight: 700 }}
            />
            <Pill kind={canViewFees ? 'ok' : 'amber'}>
              {canViewFees ? 'Monetary Fees: Visible' : 'Monetary Fees: Redacted (Hours-Only)'}
            </Pill>
            <Pill kind="line">{result.totals.rowCount} Matching Rows</Pill>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => downloadFile('export_csv', 'csv')}>
              Export Safe CSV ↓
            </button>
            <button type="button" className="btn btn-sm btn-acc" disabled={busy} onClick={() => downloadFile('export_excel', 'xls')}>
              Export Multi-Tab Excel (.xls) ↓
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={handlePrintReportPdf}>
              Print / Save PDF ⎙
            </button>
          </div>
        </div>
      </Frame>

      {toast && <div className="frame" style={{ padding: '10px 14px', borderLeft: '4px solid var(--ok)', fontSize: 13 }}>{toast}</div>}
      {errorMsg && <div className="frame" style={{ padding: '10px 14px', borderLeft: '4px solid var(--bad)', color: 'var(--bad)', fontSize: 13 }}>{errorMsg}</div>}

      {/* One-Click Preset Library + Saved Presets */}
      <Frame className="no-print">
        <div className="panel-head">
          <h2>12 One-Click Executive &amp; Operational Report Presets</h2>
          <span className="sub">Each preset respects role ACL, crew scoping, and fee-visibility redaction</span>
        </div>
        <div style={{ padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(235px, 1fr))', gap: 8 }}>
          {REPORT_PRESETS.map(p => (
            <button
              key={p.id}
              type="button"
              className="card"
              onClick={() => applyPreset(p.spec, p.name, p.id)}
              style={{
                textAlign: 'left',
                padding: '10px 12px',
                cursor: 'pointer',
                border: reportTitle === p.name ? '2px solid var(--acc)' : '1px solid var(--line)',
                background: reportTitle === p.name ? 'var(--surf)' : 'var(--bg)',
              }}
            >
              <div className="kicker">{p.badge}</div>
              <div style={{ fontWeight: 700, fontSize: 12.5, marginTop: 2 }}>{p.name}</div>
              <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>{p.description}</div>
            </button>
          ))}
        </div>

        {savedPresets.length > 0 && (
          <div style={{ padding: '0 14px 14px', borderTop: '1px solid var(--div2)', marginTop: 4 }}>
            <div className="kicker" style={{ marginTop: 10, marginBottom: 6 }}>Saved Workspace Reports</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {savedPresets.map(sp => (
                <div key={sp.id} style={{ display: 'flex', alignItems: 'center', gap: 4, border: '1px solid var(--line)', padding: '4px 8px', background: 'var(--bg-soft)' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => applyPreset(sp.config, sp.name)}
                    style={{ border: 'none', padding: '2px 6px' }}
                  >
                    ★ {sp.name} ({sp.author_name})
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => deleteSavedPreset(sp.id)}
                    style={{ border: 'none', padding: '2px 5px', color: 'var(--bad)' }}
                    title="Delete preset"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </Frame>

      {/* Combinatorial Query Builder */}
      <Frame className="no-print">
        <div className="panel-head">
          <h2>Combinatorial Report Builder ({subjectMeta.label})</h2>
          {!canCustomBuilder && (
            <Pill kind="amber">Preset-Only Mode (Custom Builder ACL Not Granted)</Pill>
          )}
        </div>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Row 1: Subject, Group-By, Metric & Chart */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
            <label className="field">
              <span>Subject Area</span>
              <select
                className="select"
                value={spec.subject}
                disabled={!canCustomBuilder}
                onChange={e => changeSubject(e.target.value as ReportSubjectKey)}
              >
                {Object.values(REPORT_SUBJECTS).map(s => (
                  <option key={s.key} value={s.key}>{s.label}</option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Group By (Primary Row)</span>
              <select
                className="select"
                value={spec.groupByPrimary || ''}
                disabled={!canCustomBuilder}
                onChange={e => setSpec(prev => ({ ...prev, groupByPrimary: e.target.value }))}
              >
                <option value="">— No Grouping (Totals Only) —</option>
                {groupableColumns.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </label>

            <label className="field">
              <span>Sub-Group By (Stacked Series)</span>
              <select
                className="select"
                value={spec.groupBySecondary || ''}
                disabled={!canCustomBuilder}
                onChange={e => setSpec(prev => ({ ...prev, groupBySecondary: e.target.value }))}
              >
                <option value="">— None —</option>
                {groupableColumns.filter(c => c.key !== spec.groupByPrimary).map(c => (
                  <option key={c.key} value={c.key}>{c.label}</option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Numeric Metric</span>
              <select
                className="select"
                value={spec.metricField || ''}
                disabled={!canCustomBuilder}
                onChange={e => setSpec(prev => ({ ...prev, metricField: e.target.value }))}
              >
                <option value="">Row Count</option>
                {metricColumns.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </label>

            <label className="field">
              <span>Aggregation</span>
              <select
                className="select"
                value={spec.metricAgg || 'count'}
                disabled={!canCustomBuilder}
                onChange={e => setSpec(prev => ({ ...prev, metricAgg: e.target.value as any }))}
              >
                <option value="count">Record Count</option>
                <option value="sum">Sum of Metric</option>
                <option value="avg">Average of Metric</option>
              </select>
            </label>

            <label className="field">
              <span>Chart Visualization</span>
              <select
                className="select"
                value={spec.chartMode || 'bar'}
                onChange={e => setSpec(prev => ({ ...prev, chartMode: e.target.value as any }))}
              >
                <option value="bar">Horizontal Bar</option>
                <option value="stacked">100% Stacked Bar</option>
                <option value="none">Table Only</option>
              </select>
            </label>
          </div>

          {/* Row 2: Cascading Filters */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 10, padding: 12, border: '1px solid var(--line)', background: 'var(--bg-soft)' }}>
            <label className="field">
              <span>Keyword Search</span>
              <input
                className="input"
                placeholder="Match any column..."
                value={spec.filters.search || ''}
                disabled={!canCustomBuilder}
                onChange={e => updateFilter('search', e.target.value)}
              />
            </label>

            <label className="field">
              <span>Date From</span>
              <input
                className="input mono"
                type="date"
                value={spec.filters.dateFrom || ''}
                disabled={!canCustomBuilder}
                onChange={e => updateFilter('dateFrom', e.target.value)}
              />
            </label>

            <label className="field">
              <span>Date To</span>
              <input
                className="input mono"
                type="date"
                value={spec.filters.dateTo || ''}
                disabled={!canCustomBuilder}
                onChange={e => updateFilter('dateTo', e.target.value)}
              />
            </label>

            <label className="field">
              <span>Member Account</span>
              <select
                className="select"
                value={spec.filters.memberIds?.[0] || ''}
                disabled={!canCustomBuilder}
                onChange={e => updateFilter('memberIds', e.target.value ? [e.target.value] : [])}
              >
                <option value="">All Members ({members.length})</option>
                {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>

            <label className="field">
              <span>Portfolio Group / Gem</span>
              <select
                className="select"
                value={spec.filters.groupIds?.[0] || ''}
                disabled={!canCustomBuilder}
                onChange={e => updateFilter('groupIds', e.target.value ? [e.target.value] : [])}
              >
                <option value="">All Groups</option>
                {groups.map(g => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}
              </select>
            </label>

            <label className="field">
              <span>Jurisdiction</span>
              <select
                className="select"
                value={spec.filters.jurisdictions?.[0] || ''}
                disabled={!canCustomBuilder}
                onChange={e => updateFilter('jurisdictions', e.target.value ? [e.target.value] : [])}
              >
                <option value="">All Jurisdictions</option>
                {jurisdictions.map(j => <option key={j} value={j}>{j}</option>)}
              </select>
            </label>

            <label className="field">
              <span>Consultant / Author</span>
              <select
                className="select"
                value={spec.filters.consultantIds?.[0] || ''}
                disabled={!canCustomBuilder}
                onChange={e => updateFilter('consultantIds', e.target.value ? [e.target.value] : [])}
              >
                <option value="">All Staff</option>
                {consultants.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>

            <label className="field">
              <span>Watchlist Tier</span>
              <select
                className="select"
                value={spec.filters.watchTiers?.[0] || ''}
                disabled={!canCustomBuilder}
                onChange={e => updateFilter('watchTiers', e.target.value ? [e.target.value] : [])}
              >
                <option value="">Any Watch Tier</option>
                <option value="red">Red Watch</option>
                <option value="orange">Orange Watch</option>
                <option value="yellow">Yellow Watch</option>
                <option value="green">Green</option>
              </select>
            </label>
          </div>

          {/* Row 3: Output Column Selector */}
          <div>
            <div className="kicker" style={{ marginBottom: 6 }}>
              Selected Output Columns ({spec.columns.length}) {result.meta.redactedColumns.length > 0 ? `· ${result.meta.redactedColumns.length} sensitive column(s) automatically redacted for your ACL` : ''}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {availableColumns.map(col => {
                const active = spec.columns.includes(col.key);
                return (
                  <button
                    key={col.key}
                    type="button"
                    disabled={!canCustomBuilder}
                    className={'btn btn-sm ' + (active ? 'btn-acc' : '')}
                    onClick={() => toggleColumn(col.key)}
                  >
                    {active ? '✓ ' : ''}{col.label}
                  </button>
                );
              })}
            </div>
          </div>

          {canCustomBuilder && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <form onSubmit={saveCurrentPreset} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  className="input"
                  placeholder="Save combination as preset name..."
                  value={saveName}
                  onChange={e => setSaveName(e.target.value)}
                  style={{ width: 240 }}
                />
                {canShareReports && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                    <input type="checkbox" checked={saveShared} onChange={e => setSaveShared(e.target.checked)} />
                    <span>Share with team</span>
                  </label>
                )}
                <button type="submit" className="btn btn-sm" disabled={busy || !saveName.trim()}>
                  Save Preset
                </button>
              </form>

              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => runQuery(spec)}
              >
                {busy ? 'Running Report...' : 'Run Combinatorial Query'}
              </button>
            </div>
          )}
        </div>
      </Frame>

      {/* Inline Chart + Summary Pivot */}
      <div style={{ display: 'grid', gridTemplateColumns: spec.chartMode !== 'none' ? 'minmax(0,1fr) minmax(0,1fr)' : '1fr', gap: 16, alignItems: 'start' }}>
        {spec.chartMode !== 'none' && chartData.items.length > 0 && (
          <Frame>
            <div className="panel-head">
              <h2>Visual Breakdown ({spec.chartMode === 'stacked' ? '100% Stacked Bar' : 'Horizontal Bar'})</h2>
              <span className="sub">Top {chartData.items.length} groups</span>
            </div>
            <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {chartData.items.map(item => (
                <div key={item.group} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <strong>{item.group}</strong>
                    <span className="mono">{Math.round(item.total * 100) / 100}</span>
                  </div>
                  <div style={{ height: 18, background: 'var(--bg-soft)', border: '1px solid var(--line)', display: 'flex', overflow: 'hidden' }}>
                    {spec.chartMode === 'stacked' ? (
                      item.segments.map((seg, i) => {
                        const pct = item.total > 0 ? (seg.value / item.total) * 100 : 0;
                        return (
                          <div
                            key={seg.label + i}
                            title={`${seg.label}: ${seg.value}`}
                            style={{ width: `${pct}%`, background: STACK_COLORS[i % STACK_COLORS.length], height: '100%' }}
                          />
                        );
                      })
                    ) : (
                      <div
                        style={{
                          width: `${Math.min(100, (item.total / chartData.maxVal) * 100)}%`,
                          background: 'var(--acc)',
                          height: '100%',
                        }}
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Frame>
        )}

        <Frame>
          <div className="panel-head">
            <h2>Pivot Summary</h2>
            <span className="sub">Total Records: {result.totals.rowCount} · Metric Sum: {result.totals.metricSum}</span>
          </div>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Group</th>
                  {result.groupBySecondary && <th>Sub-Group</th>}
                  <th>Count</th>
                  <th>Sum</th>
                  <th>Avg</th>
                  <th>% Share</th>
                </tr>
              </thead>
              <tbody>
                {result.summaryRows.map((sr: PivotSummaryRow, idx: number) => (
                  <tr key={idx}>
                    <td style={{ fontWeight: 600 }}>{sr.groupPrimary}</td>
                    {result.groupBySecondary && <td>{sr.groupSecondary || '—'}</td>}
                    <td className="mono">{sr.count}</td>
                    <td className="mono">{sr.sum}</td>
                    <td className="mono">{sr.avg}</td>
                    <td className="mono">{sr.pctOfTotal}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Frame>
      </div>

      {/* Underlying Records Preview */}
      <Frame>
        <div className="panel-head">
          <h2>Underlying Records ({result.rows.length > 250 ? `Showing 250 of ${result.rows.length}` : result.rows.length})</h2>
          <span className="sub">Full filtered dataset downloads in CSV &amp; Multi-Tab Excel</span>
        </div>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                {result.columns.map(col => <th key={col.key}>{col.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {result.rows.slice(0, 250).map((row, rIdx) => (
                <tr key={rIdx}>
                  {result.columns.map(col => (
                    <td key={col.key} className={col.type !== 'string' ? 'mono' : undefined}>
                      {formatCellValue(row[col.key], col.type)}
                    </td>
                  ))}
                </tr>
              ))}
              {result.rows.length === 0 && (
                <tr><td colSpan={Math.max(1, result.columns.length)} className="muted">No records match the active filter combination.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Frame>
    </div>
  );
}
