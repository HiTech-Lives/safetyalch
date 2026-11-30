'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Frame, Pill } from './ui';
import {
  FED_OSHA_PARTS,
  OSHA_MODULES,
  OshaConfig,
  OshaModuleKey,
  formatCalOshaTitle8Url,
  validateForm300A,
} from '@/lib/osha-catalog';

type HubTab = 'modules' | 'standards' | 'enforcement' | 'ita300a';

export default function OshaConnectorsHub({
  initialState,
  runs,
  inspections,
  submissions,
  members,
  canManageOsha,
  hasTeamWorkspace,
}: {
  initialState: {
    config: OshaConfig;
    maskedSecrets: { dolApiKey: string; itaApiToken: string };
    hasDolKey: boolean;
    hasItaToken: boolean;
  };
  runs: any[];
  inspections: any[];
  submissions: any[];
  members: any[];
  canManageOsha: boolean;
  hasTeamWorkspace: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<HubTab>('modules');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Module toggles & keys
  const [config, setConfig] = useState<OshaConfig>(initialState.config);
  const [dolApiKeyInput, setDolApiKeyInput] = useState('');
  const [itaApiTokenInput, setItaApiTokenInput] = useState('');

  // Standards / eCFR / Title 8 / FedRegister state
  const [ecfrQuery, setEcfrQuery] = useState('excavation trenching');
  const [ecfrPart, setEcfrPart] = useState('');
  const [ecfrResults, setEcfrResults] = useState<any[]>([]);
  const [title8Section, setTitle8Section] = useState('3203');
  const [title8Results, setTitle8Results] = useState<any[]>([]);
  const [fedRegTerm, setFedRegTerm] = useState('');
  const [fedRegDocs, setFedRegDocs] = useState<any[]>([]);

  // DOL v4 Enforcement state
  const [enfMemberId, setEnfMemberId] = useState(members[0]?.id || '');
  const [enfName, setEnfName] = useState(members[0]?.osha_establishment_name || members[0]?.name || '');
  const [enfState, setEnfState] = useState('CA');

  // Form 300A ITA state
  const [sMemberId, setSMemberId] = useState(members[0]?.id || '');
  const defaultMember = members[0] || {};
  const [sYear, setSYear] = useState(new Date().getFullYear() - 1);
  const [sEstabName, setSEstabName] = useState(defaultMember.osha_establishment_name || defaultMember.name || '');
  const [sItaEstabId, setSItaEstabId] = useState(defaultMember.osha_establishment_id || '');
  const [sEin, setSEin] = useState(defaultMember.fein || '');
  const [sNaics, setSNaics] = useState(defaultMember.naics_code || '');
  const [sAvgEmp, setSAvgEmp] = useState(Number(defaultMember.employee_count || 45));
  const [sHours, setSHours] = useState(Number(defaultMember.employee_count || 45) * 2000);
  const [sNoInjuries, setSNoInjuries] = useState(false);
  const [sDeaths, setSDeaths] = useState(0);
  const [sDafwCases, setSDafwCases] = useState(1);
  const [sDjtrCases, setSDjtrCases] = useState(0);
  const [sOtherCases, setSOtherCases] = useState(1);
  const [sDaysAway, setSDaysAway] = useState(4);
  const [sDaysRestr, setSDaysRestr] = useState(0);
  const [sInjuries, setSInjuries] = useState(2);
  const [sSkin, setSSkin] = useState(0);
  const [sResp, setSResp] = useState(0);
  const [sPoison, setSPoison] = useState(0);
  const [sHearing, setSHearing] = useState(0);
  const [sOtherIll, setSOtherIll] = useState(0);
  const [sCertName, setSCertName] = useState('');
  const [sCertTitle, setSCertTitle] = useState('Safety Director');
  const [sCertPhone, setSCertPhone] = useState('');
  const [sEnv, setSEnv] = useState<'sandbox' | 'production'>(initialState.config.itaEnvironment || 'sandbox');

  const liveValidation = useMemo(
    () =>
      validateForm300A({
        establishment_name: sEstabName,
        calendar_year: sYear,
        annual_average_employees: sAvgEmp,
        total_hours_worked: sHours,
        no_injuries_illnesses: sNoInjuries,
        deaths: sDeaths,
        days_away_cases: sDafwCases,
        job_transfer_restriction_cases: sDjtrCases,
        other_recordable_cases: sOtherCases,
        total_days_away: sDaysAway,
        total_days_restricted: sDaysRestr,
        total_injuries: sInjuries,
        total_skin_disorders: sSkin,
        total_respiratory_conditions: sResp,
        total_poisonings: sPoison,
        total_hearing_loss: sHearing,
        total_other_illnesses: sOtherIll,
      }),
    [
      sEstabName,
      sYear,
      sAvgEmp,
      sHours,
      sNoInjuries,
      sDeaths,
      sDafwCases,
      sDjtrCases,
      sOtherCases,
      sDaysAway,
      sDaysRestr,
      sInjuries,
      sSkin,
      sResp,
      sPoison,
      sHearing,
      sOtherIll,
    ]
  );

  function onSelect300AMember(id: string) {
    setSMemberId(id);
    const m = members.find(x => x.id === id);
    if (m) {
      setSEstabName(m.osha_establishment_name || m.name || '');
      setSItaEstabId(m.osha_establishment_id || '');
      setSEin(m.fein || '');
      setSNaics(m.naics_code || '');
      if (m.employee_count) {
        setSAvgEmp(Number(m.employee_count));
        setSHours(Number(m.employee_count) * 2000);
      }
    }
  }

  function onSelectEnfMember(id: string) {
    setEnfMemberId(id);
    const m = members.find(x => x.id === id);
    if (m) {
      setEnfName(m.osha_establishment_name || m.name || '');
      setEnfState(m.sites?.[0]?.jurisdiction || '');
    }
  }

  async function callApi(payload: Record<string, unknown>) {
    setBusy(true);
    setToast(null);
    setErrMsg(null);
    try {
      const res = await fetch('/api/osha', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrMsg(data.error || 'OSHA connector call failed.');
        return null;
      }
      if (data.message || data.summary) setToast(data.message || data.summary);
      router.refresh();
      return data;
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Network error.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  function toggleModule(key: OshaModuleKey) {
    setConfig(prev => ({
      ...prev,
      modules: {
        ...prev.modules,
        [key]: { enabled: !prev.modules[key]?.enabled },
      },
    }));
  }

  function togglePart(part: string) {
    setConfig(prev => ({
      ...prev,
      enabledParts: prev.enabledParts.includes(part)
        ? prev.enabledParts.filter(p => p !== part)
        : [...prev.enabledParts, part],
    }));
  }

  const activeCount = Object.values(config.modules).filter(m => m.enabled).length;

  return (
    <Frame style={{ marginBottom: 18 }}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            Modular Cal/OSHA &amp; FedOSHA Connectors + Form 300A ITA
            <Pill kind="acc">{activeCount} / 5 Modules Enabled</Pill>
            <Pill kind={initialState.hasDolKey ? 'ok' : 'line'}>
              DOL v4 Key: {initialState.hasDolKey ? 'Configured' : 'Needs Key'}
            </Pill>
            <Pill kind={initialState.hasItaToken ? 'ok' : 'line'}>
              ITA Token: {initialState.hasItaToken ? `Configured (${config.itaEnvironment})` : 'Needs Token'}
            </Pill>
          </h2>
          <div className="sub">
            Enable only the connectors you need per workspace · eCFR 29 CFR Parts 1904–1928 · Federal Register · Cal/OSHA Title 8 · DOL Enforcement v4 · ITA Form 300A
          </div>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => setOpen(o => !o)}>
          {open ? 'Collapse Connectors ▲' : 'Expand Connectors ▼'}
        </button>
      </div>

      {open && (
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {toast && <div className="frame strong" style={{ padding: '10px 14px', fontSize: 13, borderLeft: '4px solid var(--ok)' }}>{toast}</div>}
          {errMsg && <div className="frame" style={{ padding: '10px 14px', fontSize: 13, borderLeft: '4px solid var(--bad)', color: 'var(--bad)' }}>{errMsg}</div>}

          <div className="tabs">
            <button type="button" className={'tab ' + (tab === 'modules' ? 'on' : '')} onClick={() => setTab('modules')}>
              1. Modular Toggles &amp; Credentials
            </button>
            <button type="button" className={'tab ' + (tab === 'standards' ? 'on' : '')} onClick={() => setTab('standards')}>
              2. FedOSHA 29 CFR &amp; Cal/OSHA Title 8 Pulls
            </button>
            {hasTeamWorkspace && (
              <>
                <button type="button" className={'tab ' + (tab === 'enforcement' ? 'on' : '')} onClick={() => setTab('enforcement')}>
                  3. DOL v4 Enforcement Pull ({inspections.length})
                </button>
                <button type="button" className={'tab ' + (tab === 'ita300a' ? 'on' : '')} onClick={() => setTab('ita300a')}>
                  4. Form 300A ITA Write-Submission ({submissions.length})
                </button>
              </>
            )}
          </div>

          {tab === 'modules' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 12 }}>
                {OSHA_MODULES.map(mod => {
                  const enabled = Boolean(config.modules[mod.key]?.enabled);
                  return (
                    <div
                      key={mod.key}
                      style={{
                        border: '1px solid var(--line)',
                        borderLeft: enabled ? '4px solid var(--ok)' : '4px solid var(--n4)',
                        padding: 12,
                        background: enabled ? 'var(--surf)' : 'var(--bg)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div>
                          <div className="kicker">{mod.agency} · {mod.mode.toUpperCase()}</div>
                          <strong style={{ fontSize: 13.5 }}>{mod.title}</strong>
                        </div>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: canManageOsha ? 'pointer' : 'default' }}>
                          <input
                            type="checkbox"
                            checked={enabled}
                            disabled={!canManageOsha}
                            onChange={() => toggleModule(mod.key)}
                          />
                          {enabled ? 'Enabled' : 'Disabled'}
                        </label>
                      </div>
                      <p style={{ margin: 0, fontSize: 12, color: 'var(--n7)', lineHeight: 1.45 }}>{mod.description}</p>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', fontSize: 11 }}>
                        <span className="mono muted">{mod.endpointSummary}</span>
                        <Pill kind={mod.requiresKey ? 'amber' : 'ok'}>
                          {mod.requiresKey ? `Needs ${mod.keyEnvName}` : 'No Key Required'}
                        </Pill>
                      </div>
                    </div>
                  );
                })}
              </div>

              {hasTeamWorkspace && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14, padding: 14, border: '1px solid var(--line)', background: 'var(--bg-soft)' }}>
                  <div>
                    <div className="kicker">FedOSHA Title 29 Parts Included in Sync</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                      {FED_OSHA_PARTS.map(p => {
                        const on = config.enabledParts.includes(p);
                        return (
                          <button
                            key={p}
                            type="button"
                            disabled={!canManageOsha}
                            className={'btn btn-sm ' + (on ? 'btn-acc' : '')}
                            onClick={() => togglePart(p)}
                          >
                            Part {p}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label className="field">
                    <span>DOL_API_KEY (AES-256-GCM Encrypted {initialState.maskedSecrets.dolApiKey ? `· ${initialState.maskedSecrets.dolApiKey}` : ''})</span>
                    <input
                      className="input mono"
                      type="password"
                      placeholder={initialState.hasDolKey ? 'Leave blank to keep existing DOL key' : 'Paste DOL Open Data v4 X-API-KEY'}
                      value={dolApiKeyInput}
                      disabled={!canManageOsha}
                      onChange={e => setDolApiKeyInput(e.target.value)}
                    />
                  </label>

                  <label className="field">
                    <span>OSHA_ITA_API_TOKEN ({initialState.maskedSecrets.itaApiToken ? initialState.maskedSecrets.itaApiToken : 'Not stored'})</span>
                    <input
                      className="input mono"
                      type="password"
                      placeholder={initialState.hasItaToken ? 'Leave blank to keep existing ITA Bearer token' : 'Paste OSHA ITA Bearer Token'}
                      value={itaApiTokenInput}
                      disabled={!canManageOsha}
                      onChange={e => setItaApiTokenInput(e.target.value)}
                    />
                  </label>

                  <label className="field">
                    <span>Default ITA Target Environment</span>
                    <select
                      className="select"
                      value={config.itaEnvironment}
                      disabled={!canManageOsha}
                      onChange={e => setConfig(prev => ({ ...prev, itaEnvironment: e.target.value === 'production' ? 'production' : 'sandbox' }))}
                    >
                      <option value="sandbox">Sandbox (preview.osha.gov/oshaApi/v1)</option>
                      <option value="production">Production (www.osha.gov/oshaApi/v1)</option>
                    </select>
                  </label>
                </div>
              )}

              {hasTeamWorkspace && canManageOsha && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() =>
                      callApi({
                        action: 'save_config',
                        modules: config.modules,
                        enabledParts: config.enabledParts,
                        itaEnvironment: config.itaEnvironment,
                        dolApiKey: dolApiKeyInput || undefined,
                        itaApiToken: itaApiTokenInput || undefined,
                      }).then(r => {
                        if (r) {
                          setDolApiKeyInput('');
                          setItaApiTokenInput('');
                        }
                      })
                    }
                  >
                    {busy ? 'Saving...' : 'Save Modular OSHA Settings'}
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'standards' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
                {/* FedOSHA 29 CFR eCFR */}
                <div style={{ border: '1px solid var(--line)', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>FedOSHA 29 CFR eCFR Sync &amp; Search</strong>
                    <Pill kind={config.modules.fed_ecfr.enabled ? 'ok' : 'line'}>
                      {config.modules.fed_ecfr.enabled ? 'Active' : 'Disabled'}
                    </Pill>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy || !config.modules.fed_ecfr.enabled}
                    onClick={() => callApi({ action: 'sync_standards', connector: 'fed_ecfr', parts: config.enabledParts })}
                  >
                    Sync Live 29 CFR Parts ({config.enabledParts.join(', ')})
                  </button>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input"
                      placeholder="Search Title 29 eCFR..."
                      value={ecfrQuery}
                      onChange={e => setEcfrQuery(e.target.value)}
                    />
                    <select className="select" value={ecfrPart} onChange={e => setEcfrPart(e.target.value)} style={{ width: 110 }}>
                      <option value="">All Parts</option>
                      {FED_OSHA_PARTS.map(p => <option key={p} value={p}>Part {p}</option>)}
                    </select>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy || !config.modules.fed_ecfr.enabled}
                      onClick={() =>
                        callApi({ action: 'search_ecfr', query: ecfrQuery, part: ecfrPart || undefined }).then(d => {
                          if (d?.results) setEcfrResults(d.results);
                        })
                      }
                    >
                      Search eCFR
                    </button>
                  </div>
                  {ecfrResults.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflow: 'auto' }}>
                      {ecfrResults.map((r, idx) => (
                        <div key={idx} style={{ padding: 8, border: '1px solid var(--div2)', fontSize: 12 }}>
                          <a href={r.url} target="_blank" rel="noreferrer" style={{ fontWeight: 700 }}>{r.citation || r.title} ↗</a>
                          <div className="muted">{r.excerpt?.slice(0, 180)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Cal/OSHA Title 8 */}
                <div style={{ border: '1px solid var(--line)', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>Cal/OSHA Title 8 DIR &amp; Data.ca.gov</strong>
                    <Pill kind={config.modules.calosha_title8.enabled ? 'ok' : 'line'}>
                      {config.modules.calosha_title8.enabled ? 'Active' : 'Disabled'}
                    </Pill>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input mono"
                      placeholder="Section e.g. 3203, 1541.1, 3395"
                      value={title8Section}
                      onChange={e => setTitle8Section(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy || !config.modules.calosha_title8.enabled}
                      onClick={() =>
                        callApi({ action: 'sync_standards', connector: 'calosha_title8', section: title8Section }).then(d => {
                          if (d?.results?.calosha_title8?.results) setTitle8Results(d.results.calosha_title8.results);
                        })
                      }
                    >
                      Check §
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy || !config.modules.calosha_title8.enabled}
                      onClick={() =>
                        callApi({ action: 'sync_standards', connector: 'calosha_title8' }).then(d => {
                          if (d?.results?.calosha_title8?.results) setTitle8Results(d.results.calosha_title8.results);
                        })
                      }
                    >
                      Sync All CA Library
                    </button>
                  </div>
                  <div className="sub">
                    Direct URL pattern: <span className="mono">{formatCalOshaTitle8Url(title8Section || '3203')}</span>
                  </div>
                  {title8Results.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflow: 'auto' }}>
                      {title8Results.map((r, i) => (
                        <div key={i} style={{ padding: 8, border: '1px solid var(--div2)', fontSize: 12 }}>
                          <a href={r.url} target="_blank" rel="noreferrer" style={{ fontWeight: 700 }}>
                            {r.code} (HTTP {r.status}) ↗
                          </a>
                          <div className="muted">{r.excerpt?.slice(0, 170) || r.error}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Federal Register */}
                <div style={{ border: '1px solid var(--line)', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>Federal Register Rulemaking Feed</strong>
                    <Pill kind={config.modules.fed_register.enabled ? 'ok' : 'line'}>
                      {config.modules.fed_register.enabled ? 'Active' : 'Disabled'}
                    </Pill>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="input"
                      placeholder="Filter topic (e.g. heat, silica, walkaround)"
                      value={fedRegTerm}
                      onChange={e => setFedRegTerm(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy || !config.modules.fed_register.enabled}
                      onClick={() =>
                        callApi({ action: 'fetch_rulemaking', term: fedRegTerm }).then(d => {
                          if (d?.documents) setFedRegDocs(d.documents);
                        })
                      }
                    >
                      Pull Notices
                    </button>
                  </div>
                  {fedRegDocs.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflow: 'auto' }}>
                      {fedRegDocs.map(doc => (
                        <div key={doc.document_number} style={{ padding: 8, border: '1px solid var(--div2)', fontSize: 12 }}>
                          <a href={doc.html_url} target="_blank" rel="noreferrer" style={{ fontWeight: 700 }}>{doc.title} ↗</a>
                          <div className="sub">{doc.type} · {doc.publication_date}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {runs.length > 0 && (
                <div className="table-wrap">
                  <table className="tbl">
                    <thead>
                      <tr><th>Started</th><th>Connector</th><th>Status</th><th>Checked / Updated</th><th>Summary</th></tr>
                    </thead>
                    <tbody>
                      {runs.slice(0, 8).map(r => (
                        <tr key={r.id}>
                          <td className="mono">{String(r.started_at).slice(0, 16)}</td>
                          <td className="mono">{r.connector_key}</td>
                          <td><Pill kind={r.status === 'ok' ? 'ok' : 'danger'}>{r.status}</Pill></td>
                          <td className="mono">{r.items_checked} / {r.items_updated}</td>
                          <td style={{ fontSize: 12.5 }}>{r.summary_text}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'enforcement' && hasTeamWorkspace && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, padding: 12, border: '1px solid var(--line)', background: 'var(--bg-soft)', alignItems: 'end' }}>
                <label className="field">
                  <span>Link to Member Account</span>
                  <select className="select" value={enfMemberId} onChange={e => onSelectEnfMember(e.target.value)}>
                    <option value="">— Unlinked Query —</option>
                    {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Establishment Search Name *</span>
                  <input className="input" value={enfName} onChange={e => setEnfName(e.target.value)} placeholder="e.g. Pacific Coast Framing" />
                </label>
                <label className="field">
                  <span>State (Optional, CA pulls Cal/OSHA)</span>
                  <input className="input mono" value={enfState} onChange={e => setEnfState(e.target.value)} maxLength={2} placeholder="CA" />
                </label>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !config.modules.dol_enforcement_v4.enabled || !canManageOsha}
                  onClick={() =>
                    callApi({
                      action: 'pull_enforcement',
                      memberId: enfMemberId || undefined,
                      establishmentName: enfName,
                      state: enfState || undefined,
                    })
                  }
                >
                  {config.modules.dol_enforcement_v4.enabled ? 'Pull DOL v4 Enforcement' : 'Enable DOL v4 Module First'}
                </button>
              </div>

              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr><th>Activity #</th><th>Member</th><th>Source</th><th>Establishment</th><th>State</th><th>Open Date</th><th>Violations (SWR)</th><th>Current Penalty</th></tr>
                  </thead>
                  <tbody>
                    {inspections.map(oi => (
                      <tr key={oi.id}>
                        <td className="mono">{oi.activity_nr}</td>
                        <td>{oi.member_name || '—'}</td>
                        <td><Pill kind="line">{oi.jurisdiction_source}</Pill></td>
                        <td>{oi.estab_name}</td>
                        <td className="mono">{oi.site_state || '—'}</td>
                        <td className="mono">{oi.open_date || '—'}</td>
                        <td className="mono">{oi.violations_count} ({oi.serious_willful_repeat_count})</td>
                        <td className="mono">${Number(oi.total_current_penalty || 0).toLocaleString()}</td>
                      </tr>
                    ))}
                    {inspections.length === 0 && (
                      <tr><td colSpan={8} className="muted">No DOL enforcement records pulled yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'ita300a' && hasTeamWorkspace && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.3fr) minmax(260px,0.7fr)', gap: 16, alignItems: 'start' }}>
                <div style={{ border: '1px solid var(--line)', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <strong>OSHA Form 300A Electronic Recordkeeping Worksheet (Zero-PII)</strong>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                    <label className="field">
                      <span>Member Account *</span>
                      <select className="select" value={sMemberId} onChange={e => onSelect300AMember(e.target.value)}>
                        {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </select>
                    </label>
                    <label className="field">
                      <span>Calendar Year *</span>
                      <input className="input mono" type="number" value={sYear} onChange={e => setSYear(Number(e.target.value))} />
                    </label>
                    <label className="field">
                      <span>Establishment Name *</span>
                      <input className="input" value={sEstabName} onChange={e => setSEstabName(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>ITA Establishment ID</span>
                      <input className="input mono" value={sItaEstabId} onChange={e => setSItaEstabId(e.target.value)} placeholder="Optional ITA ID" />
                    </label>
                    <label className="field">
                      <span>NAICS Code</span>
                      <input className="input mono" value={sNaics} onChange={e => setSNaics(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>EIN / FEIN</span>
                      <input className="input mono" value={sEin} onChange={e => setSEin(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>Avg Employees (Line 1)</span>
                      <input className="input mono" type="number" value={sAvgEmp} onChange={e => setSAvgEmp(Number(e.target.value))} />
                    </label>
                    <label className="field">
                      <span>Total Hours Worked (Line 2)</span>
                      <input className="input mono" type="number" value={sHours} onChange={e => setSHours(Number(e.target.value))} />
                    </label>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                    <input type="checkbox" checked={sNoInjuries} onChange={e => setSNoInjuries(e.target.checked)} />
                    <span>No injuries or illnesses occurred at this establishment during {sYear}</span>
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                    <label className="field"><span>G: Deaths</span><input className="input mono" type="number" min={0} value={sDeaths} onChange={e => setSDeaths(Number(e.target.value))} /></label>
                    <label className="field"><span>H: DAFW Cases</span><input className="input mono" type="number" min={0} value={sDafwCases} onChange={e => setSDafwCases(Number(e.target.value))} /></label>
                    <label className="field"><span>I: Job Transfer/Restr</span><input className="input mono" type="number" min={0} value={sDjtrCases} onChange={e => setSDjtrCases(Number(e.target.value))} /></label>
                    <label className="field"><span>J: Other Recordable</span><input className="input mono" type="number" min={0} value={sOtherCases} onChange={e => setSOtherCases(Number(e.target.value))} /></label>
                    <label className="field"><span>K: Days Away</span><input className="input mono" type="number" min={0} value={sDaysAway} onChange={e => setSDaysAway(Number(e.target.value))} /></label>
                    <label className="field"><span>L: Days Restricted</span><input className="input mono" type="number" min={0} value={sDaysRestr} onChange={e => setSDaysRestr(Number(e.target.value))} /></label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                    <label className="field"><span>M1: Injuries</span><input className="input mono" type="number" min={0} value={sInjuries} onChange={e => setSInjuries(Number(e.target.value))} /></label>
                    <label className="field"><span>M2: Skin</span><input className="input mono" type="number" min={0} value={sSkin} onChange={e => setSSkin(Number(e.target.value))} /></label>
                    <label className="field"><span>M3: Respiratory</span><input className="input mono" type="number" min={0} value={sResp} onChange={e => setSResp(Number(e.target.value))} /></label>
                    <label className="field"><span>M4: Poisoning</span><input className="input mono" type="number" min={0} value={sPoison} onChange={e => setSPoison(Number(e.target.value))} /></label>
                    <label className="field"><span>M5: Hearing</span><input className="input mono" type="number" min={0} value={sHearing} onChange={e => setSHearing(Number(e.target.value))} /></label>
                    <label className="field"><span>M6: Other Illness</span><input className="input mono" type="number" min={0} value={sOtherIll} onChange={e => setSOtherIll(Number(e.target.value))} /></label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                    <label className="field"><span>Company Executive Name</span><input className="input" value={sCertName} onChange={e => setSCertName(e.target.value)} /></label>
                    <label className="field"><span>Executive Title</span><input className="input" value={sCertTitle} onChange={e => setSCertTitle(e.target.value)} /></label>
                    <label className="field"><span>Executive Phone</span><input className="input" value={sCertPhone} onChange={e => setSCertPhone(e.target.value)} /></label>
                    <label className="field">
                      <span>Target Environment</span>
                      <select className="select" value={sEnv} onChange={e => setSEnv(e.target.value === 'production' ? 'production' : 'sandbox')}>
                        <option value="sandbox">ITA Sandbox (preview.osha.gov)</option>
                        <option value="production">ITA Production (www.osha.gov)</option>
                      </select>
                    </label>
                  </div>

                  {canManageOsha && (
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy || !sMemberId}
                        onClick={() =>
                          callApi({
                            action: 'save_300a',
                            memberId: sMemberId,
                            establishment_name: sEstabName,
                            ita_establishment_id: sItaEstabId,
                            ein: sEin,
                            naics_code: sNaics,
                            calendar_year: sYear,
                            annual_average_employees: sAvgEmp,
                            total_hours_worked: sHours,
                            no_injuries_illnesses: sNoInjuries,
                            deaths: sDeaths,
                            days_away_cases: sDafwCases,
                            job_transfer_restriction_cases: sDjtrCases,
                            other_recordable_cases: sOtherCases,
                            total_days_away: sDaysAway,
                            total_days_restricted: sDaysRestr,
                            total_injuries: sInjuries,
                            total_skin_disorders: sSkin,
                            total_respiratory_conditions: sResp,
                            total_poisonings: sPoison,
                            total_hearing_loss: sHearing,
                            total_other_illnesses: sOtherIll,
                            certifier_name: sCertName,
                            certifier_title: sCertTitle,
                            certifier_phone: sCertPhone,
                            target_environment: sEnv,
                          })
                        }
                      >
                        Validate &amp; Save Form 300A Record
                      </button>
                    </div>
                  )}
                </div>

                <div style={{ border: '1px solid var(--line)', padding: 14, background: 'var(--bg-soft)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <strong>Live Zero-PII &amp; OSHA Parity Check</strong>
                  <div className="stats" style={{ gridTemplateColumns: '1fr 1fr' }}>
                    <div className="stat"><div className="k">TRIR Rate</div><div className="v">{liveValidation.trir}</div></div>
                    <div className="stat"><div className="k">DART Rate</div><div className="v">{liveValidation.dart}</div></div>
                  </div>
                  <div style={{ fontSize: 12.5 }}>
                    Outcomes (G+H+I+J): <strong>{liveValidation.totalCases}</strong> vs Conditions (M1..M6): <strong>{liveValidation.totalConditions}</strong>
                  </div>
                  {liveValidation.ok ? (
                    <Pill kind="ok">✓ Ready for OSHA ITA Submission</Pill>
                  ) : (
                    <div style={{ color: 'var(--bad)', fontSize: 12 }}>
                      {liveValidation.errors.map((er, i) => <div key={i}>• {er}</div>)}
                    </div>
                  )}
                </div>
              </div>

              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr><th>Year</th><th>Member / Establishment</th><th>Emp / Hours</th><th>Cases</th><th>Env / Status</th><th>Confirmation ID</th><th></th></tr>
                  </thead>
                  <tbody>
                    {submissions.map(sub => {
                      const total = Number(sub.deaths) + Number(sub.days_away_cases) + Number(sub.job_transfer_restriction_cases) + Number(sub.other_recordable_cases);
                      return (
                        <tr key={sub.id}>
                          <td className="mono" style={{ fontWeight: 700 }}>{sub.calendar_year}</td>
                          <td>
                            <div style={{ fontWeight: 600 }}>{sub.establishment_name}</div>
                            <div className="sub">{sub.member_name}</div>
                          </td>
                          <td className="mono">{sub.annual_average_employees} / {Number(sub.total_hours_worked).toLocaleString()}h</td>
                          <td className="mono">{total}</td>
                          <td><Pill kind={String(sub.status).startsWith('submitted') ? 'ok' : sub.status === 'validated' ? 'acc' : 'amber'}>{sub.target_environment} · {sub.status}</Pill></td>
                          <td className="mono">{sub.ita_confirmation_id || '—'}</td>
                          <td>
                            {canManageOsha && (
                              <button
                                type="button"
                                className="btn btn-sm btn-acc"
                                disabled={busy || !config.modules.osha_ita_300a.enabled || sub.status === 'draft'}
                                onClick={() => callApi({ action: 'submit_300a', submissionId: sub.id, targetEnvironment: sub.target_environment })}
                              >
                                {config.modules.osha_ita_300a.enabled ? `Submit (${sub.target_environment})` : 'ITA Disabled'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {submissions.length === 0 && (
                      <tr><td colSpan={7} className="muted">No Form 300A submissions recorded yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </Frame>
  );
}
