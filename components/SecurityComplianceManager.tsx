'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Frame, Pill } from './ui';

export default function SecurityComplianceManager({ initialState }: { initialState: any }) {
  const router = useRouter();
  const [tab, setTab] = useState<'mfa' | 'posture'>('mfa');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // MFA Setup / Disable state
  const [setupSecret, setSetupSecret] = useState('');
  const [formattedSecret, setFormattedSecret] = useState('');
  const [otpauthUri, setOtpauthUri] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  // Workspace Policy state
  const posture = initialState.posture;
  const [requireAdminMfa, setRequireAdminMfa] = useState(Boolean(posture?.requireAdminMfa));
  const [idleMins, setIdleMins] = useState(Number(posture?.sessionIdleTimeoutMinutes || 480));

  async function callApi(payload: Record<string, unknown>) {
    setBusy(true);
    setToast(null);
    setErrMsg(null);
    try {
      const res = await fetch('/api/security', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrMsg(data.error || 'Request failed.');
        return null;
      }
      if (data.message) setToast(data.message);
      router.refresh();
      return data;
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Network error.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  const id = initialState.identity;
  const sessions: any[] = initialState.sessions || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {toast && (
        <div className="frame strong" style={{ padding: '10px 14px', borderLeft: '4px solid var(--ok)', fontSize: 13 }}>
          {toast}
        </div>
      )}
      {errMsg && (
        <div className="frame" style={{ padding: '10px 14px', borderLeft: '4px solid var(--bad)', color: 'var(--bad)', fontSize: 13 }}>
          {errMsg}
        </div>
      )}

      <div className="tabs">
        <button type="button" className={'tab ' + (tab === 'mfa' ? 'on' : '')} onClick={() => setTab('mfa')}>
          1. My Authenticator MFA &amp; Active Sessions
        </button>
        {initialState.isAdmin && posture && (
          <button type="button" className={'tab ' + (tab === 'posture' ? 'on' : '')} onClick={() => setTab('posture')}>
            2. SOC 2 / ISO 27001 Posture, TLS &amp; Key Rotation
          </button>
        )}
      </div>

      {tab === 'mfa' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.2fr)', gap: 16, alignItems: 'start' }}>
          <Frame className={id.mfaEnabled ? 'strong' : ''}>
            <div className="panel-head">
              <h2>Two-Factor Authenticator (RFC 6238 TOTP)</h2>
              <Pill kind={id.mfaEnabled ? 'ok' : 'amber'}>{id.mfaEnabled ? 'MFA Active' : 'Not Enrolled'}</Pill>
            </div>
            <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 13, lineHeight: 1.5 }}>
                Account: <strong>{id.email}</strong>
                {id.mfaEnabled && (
                  <div className="sub" style={{ marginTop: 4 }}>
                    Recovery codes remaining: <strong className="mono">{id.recoveryCodesRemaining}</strong>
                  </div>
                )}
              </div>

              {recoveryCodes.length > 0 && (
                <div style={{ padding: 12, border: '1px solid var(--ok)', background: 'var(--bg-soft)' }}>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                    Save These 8 One-Time Recovery Codes Now:
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }} className="mono">
                    {recoveryCodes.map(rc => (
                      <div key={rc} style={{ padding: '4px 8px', background: 'var(--surf)', border: '1px solid var(--line)' }}>
                        {rc}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!id.mfaEnabled && !setupSecret && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() =>
                    callApi({ action: 'begin_mfa_setup' }).then(d => {
                      if (d?.secret) {
                        setSetupSecret(d.secret);
                        setFormattedSecret(d.formattedSecret);
                        setOtpauthUri(d.otpauthUri);
                      }
                    })
                  }
                >
                  Set Up Authenticator App (Google Auth / 1Password / Microsoft) →
                </button>
              )}

              {!id.mfaEnabled && setupSecret && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 12, border: '1px solid var(--line)', background: 'var(--bg-soft)' }}>
                  <div style={{ fontSize: 12.5 }}>
                    <strong>Step 1:</strong> Add this key to your authenticator app (or copy the `otpauth://` URI):
                  </div>
                  <div className="mono" style={{ padding: '8px 10px', background: 'var(--surf)', border: '1px solid var(--line)', fontWeight: 700, letterSpacing: '.06em' }}>
                    {formattedSecret}
                  </div>
                  <details style={{ fontSize: 11.5 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Show otpauth:// URI</summary>
                    <div className="mono" style={{ wordBreak: 'break-all', marginTop: 4 }}>{otpauthUri}</div>
                  </details>
                  <label className="field">
                    <span><strong>Step 2:</strong> Enter 6-Digit Code to Verify</span>
                    <input
                      className="input mono"
                      placeholder="123456"
                      maxLength={8}
                      value={verifyCode}
                      onChange={e => setVerifyCode(e.target.value)}
                    />
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy || !verifyCode.trim()}
                      onClick={() =>
                        callApi({ action: 'confirm_mfa_setup', secret: setupSecret, code: verifyCode }).then(d => {
                          if (d?.ok) {
                            setSetupSecret('');
                            setVerifyCode('');
                            if (Array.isArray(d.recoveryCodes)) setRecoveryCodes(d.recoveryCodes);
                          }
                        })
                      }
                    >
                      Verify &amp; Activate MFA
                    </button>
                    <button type="button" className="btn" onClick={() => setSetupSecret('')}>Cancel</button>
                  </div>
                </div>
              )}

              {id.mfaEnabled && (
                <div style={{ paddingTop: 10, borderTop: '1px solid var(--div2)', display: 'flex', gap: 8, alignItems: 'end' }}>
                  <label className="field" style={{ flex: 1 }}>
                    <span>Confirm Code to Disable MFA</span>
                    <input
                      className="input mono"
                      placeholder="6-digit or recovery code"
                      value={disableCode}
                      onChange={e => setDisableCode(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn"
                    style={{ color: 'var(--bad)' }}
                    disabled={busy || !disableCode.trim()}
                    onClick={() =>
                      callApi({ action: 'disable_mfa', code: disableCode }).then(d => {
                        if (d?.ok) setDisableCode('');
                      })
                    }
                  >
                    Disable MFA
                  </button>
                </div>
              )}
            </div>
          </Frame>

          <Frame>
            <div className="panel-head">
              <h2>Active Browser Sessions ({sessions.length})</h2>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy || sessions.length <= 1}
                onClick={() => callApi({ action: 'revoke_other_sessions' })}
              >
                Revoke Other Sessions
              </button>
            </div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr><th>Plane</th><th>IP</th><th>Started</th><th>Expires</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {sessions.map(ses => (
                    <tr key={ses.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{ses.plane}</div>
                        <div className="sub" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {ses.user_agent}
                        </div>
                      </td>
                      <td className="mono">{ses.ip_address}</td>
                      <td className="mono">{String(ses.created_at).slice(0, 16)}</td>
                      <td className="mono">{String(ses.expires_at).slice(0, 16)}</td>
                      <td>
                        {ses.isCurrent ? <Pill kind="ok">Current</Pill> : <Pill kind="line">Active</Pill>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Frame>
        </div>
      )}

      {tab === 'posture' && posture && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="stats">
            <div className="stat">
              <div className="k">MySQL Server TLS Support</div>
              <div className="v">{posture.dbTls.serverSupportsSsl}</div>
            </div>
            <div className="stat">
              <div className="k">App DB TLS Mode</div>
              <div className="v" style={{ fontSize: 16 }}>{posture.dbTls.configuredMode}</div>
            </div>
            <div className="stat">
              <div className="k">Active AES Key ID</div>
              <div className="v mono">{posture.activeKeyVersion}</div>
            </div>
            <div className="stat">
              <div className="k">Team MFA Coverage</div>
              <div className="v">{posture.mfaEnabledUsers} / {posture.mfaTotalUsers}</div>
            </div>
            <div className="stat">
              <div className="k">DB Immutability Triggers</div>
              <div className="v">{posture.triggerCount}</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            <Frame>
              <div className="panel-head"><h2>Transport Encryption (SOC 2 CC6.7 / ISO A.8.24)</h2></div>
              <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
                <div>
                  <strong>MySQL Connection:</strong>{' '}
                  <Pill kind={posture.dbTls.activeCipher ? 'ok' : posture.dbTls.serverSupportsSsl === 'YES' ? 'amber' : 'line'}>
                    {posture.dbTls.activeCipher ? `Encrypted (${posture.dbTls.activeTlsVersion} / ${posture.dbTls.activeCipher})` : 'Unencrypted (Plaintext)'}
                  </Pill>
                </div>
                <div className="sub">
                  Server `have_ssl`: <span className="mono">{posture.dbTls.serverSupportsSsl}</span> · Supported TLS:{' '}
                  <span className="mono">{posture.dbTls.serverTlsVersions || '—'}</span> · `require_secure_transport`:{' '}
                  <span className="mono">{posture.dbTls.requireSecureTransport}</span>
                </div>
                <div style={{ padding: 10, background: 'var(--bg-soft)', border: '1px solid var(--line)', fontSize: 12 }}>
                  {posture.dbTls.serverSupportsSsl === 'YES' ? (
                    <>
                      Server supports TLS. Set <code className="mono">DATABASE_SSL_MODE=encrypt_only</code> in `.env` (for Plesk self-signed certs) or <code className="mono">DATABASE_SSL_MODE=verify_ca</code> + <code className="mono">DATABASE_SSL_CA_PATH</code> for strict CA verification.
                    </>
                  ) : (
                    <>
                      MySQL server currently reports SSL unavailable. Enable SSL in `/etc/my.cnf`, then set <code className="mono">DATABASE_SSL_MODE=encrypt_only</code> or <code className="mono">verify_ca</code>.
                    </>
                  )}
                </div>
                <div style={{ paddingTop: 6, borderTop: '1px solid var(--div2)' }}>
                  <strong>SMTP Mail Transport:</strong>{' '}
                  <Pill kind={posture.smtpTls.rejectUnauthorized ? 'ok' : 'amber'}>
                    {posture.smtpTls.minVersion} · Cert Verify {posture.smtpTls.rejectUnauthorized ? 'Strict' : 'Loopback Opt-In'}
                  </Pill>
                </div>
              </div>
            </Frame>

            <Frame>
              <div className="panel-head"><h2>Key Rotation &amp; Envelope Re-Wrapping</h2></div>
              <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
                <div>
                  Active encryption target: <strong className="mono">{posture.activeKeyVersion}</strong>
                </div>
                <div>
                  Encrypted fields audited: <strong>{posture.totalEncryptedFields}</strong> · Needing rotation:{' '}
                  <Pill kind={posture.unrotatedFields > 0 ? 'amber' : 'ok'}>{posture.unrotatedFields}</Pill>
                </div>
                <div className="sub">
                  To rotate keys cleanly without downtime: move old key to <code className="mono">APP_ENCRYPTION_KEY_PREVIOUS=k1=oldsecret</code>, set new <code className="mono">APP_ENCRYPTION_KEY_ID=k2</code> + <code className="mono">APP_ENCRYPTION_KEY=newsecret</code>, then click Re-Wrap below or run <code className="mono">npm run security:rotate-keys</code>.
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => callApi({ action: 'rewrap_secrets' })}
                >
                  Re-Wrap All Secrets to {posture.activeKeyVersion}
                </button>
              </div>
            </Frame>

            {initialState.identity.hasTeamSession && (
              <Frame>
                <div className="panel-head"><h2>Workspace Auth &amp; Session Policy</h2></div>
                <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={requireAdminMfa}
                      onChange={e => setRequireAdminMfa(e.target.checked)}
                    />
                    <span>Flag Owner &amp; Admin roles to enroll TOTP MFA (SOC 2 CC6.1)</span>
                  </label>
                  <label className="field">
                    <span>Session Max / Idle Window (Minutes)</span>
                    <input
                      className="input mono"
                      type="number"
                      min={15}
                      max={10080}
                      value={idleMins}
                      onChange={e => setIdleMins(Number(e.target.value))}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() =>
                      callApi({
                        action: 'save_workspace_policy',
                        requireAdminMfa,
                        sessionIdleTimeoutMinutes: idleMins,
                      })
                    }
                  >
                    Save Workspace Policy
                  </button>
                </div>
              </Frame>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
