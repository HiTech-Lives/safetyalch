import { NextResponse } from 'next/server';
import { requireApiSession, apiErrorResponse } from '@/lib/session';
import { q, audit } from '@/lib/db';

export async function POST(req: Request) {
  try {
    const s = await requireApiSession(req, 'team:billing.manage');
    if (s.role !== 'owner' && !s.permissions.has('team:acl.manage')) {
      return NextResponse.json(
        { error: 'Only an Owner or ACL Admin can change workspace fee visibility policy.' },
        { status: 403 }
      );
    }
    const body = await req.json();
    const mode = body.feeVisibilityMode === 'hours_only_non_owners' ? 'hours_only_non_owners' : 'acl_per_user';
    await q('UPDATE tenants SET fee_visibility_mode=? WHERE id=?', [mode, s.tenantId]);
    await audit(
      s.tenantId,
      s.user.id,
      'billing.fee_visibility_updated',
      'tenant',
      s.tenantId,
      { feeVisibilityMode: mode },
      s.impersonation?.platformUserId
    );
    return NextResponse.json({
      ok: true,
      mode,
      message:
        mode === 'hours_only_non_owners'
          ? 'Workspace set to Owner-Only Financials (non-owners see Budgeted & Logged Hours only).'
          : 'Workspace set to Per-User ACL (team:fees.view controls who sees dollar fees).',
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
