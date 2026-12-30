import { NextResponse } from 'next/server';
import { randomBytes, randomUUID } from 'node:crypto';
import { requireApiSession, apiErrorResponse } from '@/lib/session';
import { exec, one, q, audit, nowSql } from '@/lib/db';
import { genId, generateOpaqueToken, sha256Hex } from '@/lib/security';
import { getTenant } from '@/lib/queries';
import { sendMail } from '@/lib/email';
import {
  assertMemberInTenant,
  assertSiteInTenant,
  assertUserInTenant,
  assertEngagementInTenant,
} from '@/lib/acl';
import { ensureQcSchema, recordQcEvent, listQcEvents, deliverWorkJob } from '@/lib/qc';

const VALID_JOB_STATUSES = new Set([
  'received',
  'scheduled',
  'visit_done',
  'client_submitted',
  'in_qc',
  'sent_back',
  'delivered',
]);

export async function POST(req: Request) {
  try {
    const s = await requireApiSession(req);
    await ensureQcSchema();
    const body = await req.json();
    const action = body.action;

    if (action === 'create_job') {
      if (!s.permissions.has('team:members.assign') && !s.permissions.has('team:inspections.execute')) {
        return NextResponse.json({ error: 'Permission denied to create dispatch jobs.' }, { status: 403 });
      }
      const id = genId('J');
      let memberId = body.member_id || null;
      let siteId = body.site_id || null;
      const insuredName = String(body.insured_name || 'New Policyholder').trim().slice(0, 190);
      const siteAddress = String(body.site_address || '').trim().slice(0, 255);

      if (memberId) await assertMemberInTenant(s.tenantId, memberId);
      if (siteId) await assertSiteInTenant(s.tenantId, siteId);
      if (body.assigned_to) await assertUserInTenant(s.tenantId, body.assigned_to);
      if (body.engagement_id) await assertEngagementInTenant(s.tenantId, body.engagement_id);

      if (!memberId) {
        const existingMember = await one<{ id: string }>('SELECT id FROM members WHERE tenant_id=? AND name=? LIMIT 1', [
          s.tenantId,
          insuredName,
        ]);
        if (existingMember) {
          memberId = existingMember.id;
        } else {
          memberId = 'm-' + randomBytes(4).toString('hex');
          await exec('INSERT INTO members (id, tenant_id, name, industry, city) VALUES (?, ?, ?, ?, ?)', [
            memberId,
            s.tenantId,
            insuredName,
            'Construction',
            siteAddress.split(',')[1]?.trim() || 'Sacramento, CA',
          ]);
          if (body.site_contact) {
            await exec(
              'INSERT INTO member_contacts (id, member_id, name, email, is_primary) VALUES (?, ?, ?, ?, 1)',
              ['c-' + memberId, memberId, body.site_contact, body.contact_email || 'contact@example.com']
            );
          }
        }
      }

      if (!siteId && memberId) {
        const existingSite = await one<{ id: string }>('SELECT id FROM sites WHERE member_id=? LIMIT 1', [memberId]);
        if (existingSite) {
          siteId = existingSite.id;
        } else {
          siteId = 's-' + randomBytes(4).toString('hex');
          await exec('INSERT INTO sites (id, member_id, name, address, jurisdiction) VALUES (?, ?, ?, ?, ?)', [
            siteId,
            memberId,
            siteAddress || insuredName + ' Primary Site',
            siteAddress || insuredName,
            'CA',
          ]);
        }
      }

      const engagementId = body.engagement_id || null;
      let sourceId = body.source_id || null;
      let referralId = body.referral_source_id || null;
      if (engagementId) {
        const eng = await one<any>('SELECT source_id, referral_source_id FROM engagements WHERE id=? AND tenant_id=?', [
          engagementId,
          s.tenantId,
        ]);
        if (eng) {
          sourceId = sourceId || eng.source_id;
          referralId = referralId || eng.referral_source_id;
        }
      }

      const assignedTo = body.assigned_to || null;
      const visitDate = body.visit_scheduled_date || null;
      const status = body.status || (visitDate ? 'scheduled' : 'received');
      let visitId: string | null = null;

      if (visitDate && siteId) {
        visitId = 'v-' + randomBytes(4).toString('hex');
        const confirmToken = 'confirm-' + randomBytes(16).toString('hex');
        await exec(
          `INSERT INTO visits
            (id, tenant_id, site_id, form_code, lead_user_id, scheduled_for, start_time, duration_minutes, origin,
             site_contact_name, site_contact_phone, site_contact_email, confirm_token, confirm_status, job_id, created_by)
           VALUES (?, ?, ?, 'CFA', ?, ?, '09:00 AM', 120, 'assigned', ?, ?, ?, ?, 'unconfirmed', ?, ?)`,
          [
            visitId,
            s.tenantId,
            siteId,
            assignedTo,
            visitDate,
            body.site_contact || null,
            body.contact_phone || null,
            body.contact_email || null,
            confirmToken,
            id,
            s.user.id,
          ]
        );
      }

      const feeVal = Math.max(0, Number(body.fee ?? 1850));
      const budgetedHoursVal = Math.max(
        0.5,
        Number(body.budgeted_hours ?? Math.round(Math.max(2, feeVal / 185) * 10) / 10)
      );

      await exec(
        `INSERT INTO work_jobs
          (id, tenant_id, engagement_id, source_id, referral_source_id, member_id, site_id,
           title, carrier_ref, service_type, insured_name, requested_by, site_address,
           site_contact, contact_phone, contact_email, fee, budgeted_hours, status, billed, assigned_to,
           received_date, due_date, visit_scheduled_date, notes, raw_email_text, visit_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          s.tenantId,
          engagementId,
          sourceId,
          referralId,
          memberId,
          siteId,
          body.title || `${body.service_type || 'Loss Control Survey'}: ${insuredName}`,
          body.carrier_ref || null,
          body.service_type || 'Member risk control survey',
          insuredName,
          body.requested_by || null,
          siteAddress || null,
          body.site_contact || null,
          body.contact_phone || null,
          body.contact_email || null,
          feeVal,
          budgetedHoursVal,
          status,
          assignedTo,
          body.received_date || new Date().toISOString().slice(0, 10),
          body.due_date || null,
          visitDate,
          body.notes || null,
          body.raw_email_text || null,
          visitId,
        ]
      );

      await audit(s.tenantId, s.user.id, 'job.created', 'work_job', id, { insuredName, assignedTo }, s.impersonation?.platformUserId);
      return NextResponse.json({ ok: true, id, visitId });
    }

    if (action === 'get_qc_events') {
      const jobId = String(body.id || '');
      const job = await one<any>('SELECT id, inspection_id, quick_report_id FROM work_jobs WHERE id=? AND tenant_id=?', [
        jobId,
        s.tenantId,
      ]);
      if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });
      const events = await listQcEvents(s.tenantId, {
        jobId: job.id,
        linkedInspectionId: job.inspection_id || null,
        linkedQuickReportId: job.quick_report_id || null,
      });
      return NextResponse.json({ ok: true, events });
    }

    if (action === 'update_status') {
      const jobId = String(body.id);
      const nextStatus = String(body.status);
      const note = body.note ? String(body.note).trim().slice(0, 2000) : null;

      if (!VALID_JOB_STATUSES.has(nextStatus)) {
        return NextResponse.json({ error: `Invalid status "${nextStatus}".` }, { status: 400 });
      }
      if ((nextStatus === 'delivered' || nextStatus === 'sent_back') && !s.permissions.has('team:qc.approve')) {
        return NextResponse.json({ error: 'Missing team:qc.approve permission for QC review actions.' }, { status: 403 });
      }
      if (!s.permissions.has('team:inspections.execute') && !s.permissions.has('team:qc.approve')) {
        return NextResponse.json({ error: 'Permission denied.' }, { status: 403 });
      }
      if (nextStatus === 'sent_back' && !note) {
        return NextResponse.json({ error: 'Please include feedback notes explaining what needs to be fixed.' }, { status: 400 });
      }

      const job = await one<any>('SELECT * FROM work_jobs WHERE id=? AND tenant_id=?', [jobId, s.tenantId]);
      if (!job) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });

      const now = nowSql();
      if (nextStatus === 'in_qc') {
        const wasSentBack = job.status === 'sent_back';
        await exec("UPDATE work_jobs SET status='in_qc' WHERE id=? AND tenant_id=?", [jobId, s.tenantId]);
        if (job.quick_report_id) {
          await exec("UPDATE quick_reports SET status='in_qc', qc_submitted_at=? WHERE id=? AND tenant_id=? AND status<>'delivered'", [
            now,
            job.quick_report_id,
            s.tenantId,
          ]);
        }
        if (job.inspection_id) {
          await exec("UPDATE inspections SET qc_status='in_qc', qc_submitted_at=? WHERE id=? AND tenant_id=? AND submitted_at IS NULL", [
            now,
            job.inspection_id,
            s.tenantId,
          ]);
        }
        await recordQcEvent({
          tenantId: s.tenantId,
          entityType: 'work_job',
          entityId: jobId,
          jobId,
          actorUserId: s.user.id,
          action: wasSentBack ? 'resubmitted_for_qc' : 'submitted_for_qc',
          note,
        });
      } else if (nextStatus === 'sent_back') {
        await exec(
          "UPDATE work_jobs SET status='sent_back', qc_reviewed_by=?, qc_reviewed_at=?, qc_notes=? WHERE id=? AND tenant_id=?",
          [s.user.id, now, note, jobId, s.tenantId]
        );
        if (job.quick_report_id) {
          await exec(
            "UPDATE quick_reports SET status='sent_back', qc_reviewed_by=?, qc_reviewed_at=?, qc_notes=? WHERE id=? AND tenant_id=? AND status<>'delivered'",
            [s.user.id, now, note, job.quick_report_id, s.tenantId]
          );
        }
        if (job.inspection_id) {
          await exec(
            "UPDATE inspections SET qc_status='sent_back', qc_reviewed_by=?, qc_reviewed_at=?, qc_notes=? WHERE id=? AND tenant_id=? AND submitted_at IS NULL",
            [s.user.id, now, note, job.inspection_id, s.tenantId]
          );
        }
        await recordQcEvent({
          tenantId: s.tenantId,
          entityType: 'work_job',
          entityId: jobId,
          jobId,
          actorUserId: s.user.id,
          action: 'sent_back',
          note,
        });
        if (job.assigned_to) {
          const consultant = await one<{ name: string; email: string }>(
            'SELECT name, email FROM users WHERE id=? AND tenant_id=?',
            [job.assigned_to, s.tenantId]
          );
          if (consultant?.email) {
            const tenant = await getTenant(s);
            const verifiedFrom =
              tenant.brand_scopes?.email && tenant.email_sender_verified && tenant.email_sender ? tenant.email_sender : undefined;
            const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
            const fixPath = job.quick_report_id
              ? `/field/quick-report?edit=${job.quick_report_id}`
              : job.inspection_id
              ? `/field/${job.inspection_id}`
              : '/work-queue';
            await sendMail({
              to: consultant.email,
              fromName: tenant.brand_scopes?.email ? tenant.name : 'The Safety Alchemist',
              fromAddress: verifiedFrom,
              subject: `[Revisions Requested by QC] ${job.title} (${job.id})`,
              text: `${s.user.name} sent job ${job.id} ("${job.title}") back from QC for revisions.\n\nQC Feedback:\n${note}\n\nOpen to fix and resubmit:\n${appUrl}${fixPath}`,
            });
          }
        }
      } else if (nextStatus === 'delivered') {
        await deliverWorkJob(s.tenantId, jobId, s.user.id, note);
        if (job.quick_report_id) {
          await exec(
            "UPDATE quick_reports SET status='delivered', qc_reviewed_by=?, qc_reviewed_at=?, qc_notes=COALESCE(?, qc_notes) WHERE id=? AND tenant_id=? AND status<>'delivered'",
            [s.user.id, now, note, job.quick_report_id, s.tenantId]
          );
        }
        if (job.inspection_id) {
          const pendingInsp = await one<any>(
            `SELECT i.id, i.submitted_at, st.name AS site_name, m.name AS member_name,
                    c.id AS contact_id, c.name AS contact_name, c.email AS contact_email
               FROM inspections i
               JOIN sites st ON st.id = i.site_id
               JOIN members m ON m.id = st.member_id
               LEFT JOIN member_contacts c ON c.member_id = m.id AND c.is_primary = 1
              WHERE i.id=? AND i.tenant_id=?`,
            [job.inspection_id, s.tenantId]
          );
          if (pendingInsp && !pendingInsp.submitted_at) {
            await exec(
              "UPDATE inspections SET qc_status='approved', qc_reviewed_by=?, qc_reviewed_at=?, qc_notes=COALESCE(?, qc_notes), submitted_at=? WHERE id=? AND tenant_id=? AND submitted_at IS NULL",
              [s.user.id, now, note, now, job.inspection_id, s.tenantId]
            );
            if (pendingInsp.contact_id && pendingInsp.contact_email) {
              const rawToken = generateOpaqueToken();
              const tokenHash = sha256Hex(rawToken);
              const expStr = nowSql(90 * 86400 * 1000);
              await q('INSERT INTO magic_links (id, contact_id, inspection_id, token_hash, expires_at) VALUES (?,?,?,?,?)', [
                randomUUID(),
                pendingInsp.contact_id,
                job.inspection_id,
                tokenHash,
                expStr,
              ]);
              const tenant = await getTenant(s);
              const verifiedFrom =
                tenant.brand_scopes?.email && tenant.email_sender_verified && tenant.email_sender ? tenant.email_sender : undefined;
              const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
              await sendMail({
                to: pendingInsp.contact_email,
                fromName: tenant.brand_scopes?.email ? tenant.name : 'The Safety Alchemist',
                fromAddress: verifiedFrom,
                subject: `Inspection Report Ready: ${pendingInsp.member_name} · ${pendingInsp.site_name} (${job.inspection_id})`,
                text: `Hello ${pendingInsp.contact_name},\n\nYour safety assessment report (${job.inspection_id}) for ${pendingInsp.site_name} has passed QC and been finalized.\n\nView your report and respond to recommendations here:\n${appUrl}/portal/${rawToken}`,
              });
            }
          }
        }
        await recordQcEvent({
          tenantId: s.tenantId,
          entityType: 'work_job',
          entityId: jobId,
          jobId,
          actorUserId: s.user.id,
          action: 'approved',
          note: note || 'Approved & delivered from Work Queue.',
        });
      } else {
        await exec('UPDATE work_jobs SET status=? WHERE id=? AND tenant_id=?', [nextStatus, jobId, s.tenantId]);
      }

      return NextResponse.json({ ok: true });
    }

    if (action === 'assign_inspector') {
      if (!s.permissions.has('team:members.assign')) {
        return NextResponse.json({ error: 'Missing team:members.assign permission.' }, { status: 403 });
      }
      const jobId = String(body.id);
      const userId = body.assigned_to || null;
      if (userId) await assertUserInTenant(s.tenantId, userId);

      await exec('UPDATE work_jobs SET assigned_to=?, status=IF(status="received","scheduled",status) WHERE id=? AND tenant_id=?', [
        userId,
        jobId,
        s.tenantId,
      ]);
      await exec('UPDATE visits SET lead_user_id=? WHERE job_id=? AND tenant_id=?', [userId, jobId, s.tenantId]);
      return NextResponse.json({ ok: true });
    }

    if (action === 'bill_job') {
      if (!s.permissions.has('team:billing.manage')) {
        return NextResponse.json({ error: 'Missing team:billing.manage permission to mark jobs billed.' }, { status: 403 });
      }
      const jobId = String(body.id);
      const job = await one<any>('SELECT * FROM work_jobs WHERE id=? AND tenant_id=?', [jobId, s.tenantId]);
      if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
      if (job.billed) return NextResponse.json({ ok: true });

      await exec('UPDATE work_jobs SET billed=1, billed_at=? WHERE id=? AND tenant_id=?', [nowSql(), jobId, s.tenantId]);
      if (job.engagement_id) {
        await exec(
          `UPDATE engagements
              SET spent_to_date = spent_to_date + ?,
                  billed_amount = billed_amount + ?,
                  planned_amount = GREATEST(0, planned_amount - ?),
                  last_activity_at = ?
            WHERE id=? AND tenant_id=?`,
          [Number(job.fee), Number(job.fee), Number(job.fee), nowSql(), job.engagement_id, s.tenantId]
        );
      }
      await audit(s.tenantId, s.user.id, 'job.billed', 'work_job', jobId, { fee: Number(job.fee) }, s.impersonation?.platformUserId);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
