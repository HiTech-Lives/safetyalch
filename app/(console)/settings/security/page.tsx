import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import SecurityComplianceManager from '@/components/SecurityComplianceManager';
import { getOptionalSession, getOptionalPlatformSession } from '@/lib/session';
import { getSecurityCenterState } from '@/lib/security-posture';

export const dynamic = 'force-dynamic';

export default async function SecuritySettingsPage() {
  const [s, ps] = await Promise.all([getOptionalSession(), getOptionalPlatformSession()]);
  if (!s && !ps) redirect('/login?next=/settings/security');

  const state = await getSecurityCenterState({ s, ps });

  return (
    <>
      <PageHeader
        title="Security, Authenticator MFA & SOC 2 / ISO 27001 Center"
        subtitle="Manage your TOTP 2FA authenticator & active sessions, inspect MySQL/SMTP TLS, and rotate AES-256-GCM key envelopes"
      />
      <div className="content">
        <SecurityComplianceManager initialState={state} />
      </div>
    </>
  );
}
