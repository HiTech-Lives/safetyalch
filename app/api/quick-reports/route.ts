import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { requireApiSession, apiErrorResponse } from '@/lib/session';
import { exec, one, q, audit, nowSql } from '@/lib/db';
import { assertMemberInTenant, assertSiteInTenant } from '@/lib/acl';
import { canActOn, getTenant } from '@/lib/queries';
import { sendMail } from '@/lib/email';
import { ensureQcSchema, recordQcEvent, deliverWorkJob } from '@/lib/qc';

const VALID_TEMPLATES = ['post_incident', 'equipment_breakdown', 'followup_survey', 'commercial_supplement'];

export async function POST(req: Request) {
  try {
    const s = await requireApiSession(req);
    await ensureQcSchema();
    const body = await req.json();
    const action = String(body.action || '');

    if (action === 'submit_report') {
      if (!s.permissions.has('team:inspections.execute')) {
        return NextResponse.json({ error: 'Forbidden: missing permission "team:inspections.execute".' }, { status: 403 });
      }
      if (!body.consultant_verified) {
        return NextResponse.json(
          { error: 'Please confirm that you have reviewed the AI-generated report before submitting.' },
          { status: 400 }
        );
      }
      await assertMemberInTenant(s.tenantId, body.member_id);
      if (body.site_id) await assertSiteInTenant(s.tenantId, body.site_id);

      const id = 'qr-' + randomBytes(4).toString('hex');
      const now = nowSql();
      const canReleaseDirectly = Boolean(body.deliver_immediately && s.permissions.has('team:qc.approve'));
      const nextStatus = canReleaseDirectly ? 'delivered' : 'in_qc';

      await exec(
        `INSERT INTO quick_reports
          (id, tenant_id, job_id, member_id, site_id, author_id, template_type, title, incident_date,
           sections_json, photos_json, voice_transcript, field_notes, ai_generated, ai_model_used,
           consultant_verified, verified_by_name, verified_at, status, qc_submitted_at, qc_reviewed_by, qc_reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          s.tenantId,
          body.job_id || null,
          body.member_id,
          body.site_id || null,
          s.user.id,
          VALID_TEMPLATES.includes(body.template_type) ? body.template_type : 'post_incident',
          String(body.title || 'Post-Incident Loss Control Review').slice(0, 220),
          body.incident_date || new Date().toISOString().slice(0, 10),
          JSON.stringify(body.sections || {}),
          JSON.stringify(body.photos || []),
          body.voice_transcript || null,
          body.field_notes || null,
          body.ai_model_used || 'aws_bedrock:qwen.qwen2.5-32b-instruct-v1:0',
          body.verified_by_name || s.user.name,
          now,
          nextStatus,
          now,
          canReleaseDirectly ? s.user.id : null,
          canReleaseDirectly ? now : null,
        ]
      );

      if (body.job_id) {
        if (canReleaseDirectly) {
          await exec('UPDATE work_jobs SET quick_report_id=? WHERE id=? AND tenant_id=?', [id, body.job_id, s.tenantId]);
          await deliverWorkJob(s.tenantId, body.job_id, s.user.id, body.resolution_note || 'Released directly by QC reviewer.');
        } else {
          await exec("UPDATE work_jobs SET status='in_qc', quick_report_id=? WHERE id=? AND tenant_id=?", [
            id,
            body.job_id,
            s.tenantId,
          ]);
        }
      }

      await recordQcEvent({
        tenantId: s.tenantId,
        entityType: 'quick_report',
        entityId: id,
        jobId: body.job_id || null,
        actorUserId: s.user.id,
        action: 'submitted_for_qc',
        note: body.resolution_note || null,
      });
      if (canReleaseDirectly) {
        await recordQcEvent({
          tenantId: s.tenantId,
          entityType: 'quick_report',
          entityId: id,
          jobId: body.job_id || null,
          actorUserId: s.user.id,
          action: 'approved',
          note: 'Approved & released directly upon submission.',
        });
      }

      if (!canReleaseDirectly) {
        const reviewers = await q<{ email: string }>(
          `SELECT DISTINCT email FROM users
            WHERE tenant_id=? AND status='active' AND id<>? AND role IN ('supervisor','admin','owner')`,
          [s.tenantId, s.user.id]
        );
        if (reviewers.length > 0) {
          const tenant = await getTenant(s);
          const verifiedFrom =
            tenant.brand_scopes?.email && tenant.email_sender_verified && tenant.email_sender ? tenant.email_sender : undefined;
          const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
          await sendMail({
            to: reviewers.slice(0, 8).map(r => r.email),
            fromName: tenant.brand_scopes?.email ? tenant.name : 'The Safety Alchemist',
            fromAddress: verifiedFrom,
            subject: `[QC Review Requested] Quick Report ${id} · ${body.title || 'Post-Incident Review'}`,
            text: `${s.user.name} submitted Quick Report "${body.title || id}" for QC review.\n\nReview and approve or send back:\n${appUrl}/quick-reports/${id}/report`,
          });
        }
      }

      return NextResponse.json({
        ok: true,
        id,
        status: nextStatus,
        message: canReleaseDirectly
          ? `Quick Report ${id} approved and marked Delivered.`
          : `Quick Report ${id} submitted for QC review.`,
      });
    }

    if (action === 'resubmit_report') {
      if (!s.permissions.has('team:inspections.execute')) {
        return NextResponse.json({ error: 'Forbidden: missing permission "team:inspections.execute".' }, { status: 403 });
      }
      if (!body.consultant_verified) {
        return NextResponse.json(
          { error: 'Please confirm that you have reviewed the revised report before resubmitting.' },
          { status: 400 }
        );
      }
      const reportId = String(body.id || '');
      const existing = await one<any>('SELECT * FROM quick_reports WHERE id=? AND tenant_id=?', [reportId, s.tenantId]);
      if (!existing) return NextResponse.json({ error: 'Quick report not found.' }, { status: 404 });
      if (existing.status === 'delivered') {
        return NextResponse.json({ error: 'Delivered reports cannot be modified.' }, { status: 409 });
      }
      if (!(await canActOn(s, existing.author_id))) {
        return NextResponse.json({ error: 'Outside your crew scope.' }, { status: 403 });
      }

      const nextMemberId = body.member_id || existing.member_id;
      const nextSiteId = body.site_id !== undefined ? body.site_id || null : existing.site_id;
      const nextJobId = body.job_id !== undefined ? body.job_id || null : existing.job_id;
      await assertMemberInTenant(s.tenantId, nextMemberId);
      if (nextSiteId) await assertSiteInTenant(s.tenantId, nextSiteId);

      const now = nowSql();
      const canReleaseDirectly = Boolean(body.deliver_immediately && s.permissions.has('team:qc.approve'));
      const nextStatus = canReleaseDirectly ? 'delivered' : 'in_qc';

      await exec(
        `UPDATE quick_reports
            SET job_id=?, member_id=?, site_id=?, template_type=?, title=?, incident_date=?,
                sections_json=?, photos_json=?, voice_transcript=?, field_notes=?,
                consultant_verified=1, verified_by_name=?, verified_at=?,
                status=?, qc_submitted_at=?,
                qc_reviewed_by=IF(?, ?, qc_reviewed_by),
                qc_reviewed_at=IF(?, ?, qc_reviewed_at)
          WHERE id=? AND tenant_id=?`,
        [
          nextJobId,
          nextMemberId,
          nextSiteId,
          VALID_TEMPLATES.includes(body.template_type) ? body.template_type : existing.template_type,
          String(body.title || existing.title).slice(0, 220),
          body.incident_date || existing.incident_date,
          JSON.stringify(body.sections || {}),
          JSON.stringify(body.photos || []),
          body.voice_transcript ?? existing.voice_transcript,
          body.field_notes ?? existing.field_notes,
          body.verified_by_name || s.user.name,
          now,
          nextStatus,
          now,
          canReleaseDirectly ? 1 : 0,
          s.user.id,
          canReleaseDirectly ? 1 : 0,
          now,
          reportId,
          s.tenantId,
        ]
      );

      if (nextJobId) {
        if (canReleaseDirectly) {
          await exec('UPDATE work_jobs SET quick_report_id=? WHERE id=? AND tenant_id=?', [reportId, nextJobId, s.tenantId]);
          await deliverWorkJob(s.tenantId, nextJobId, s.user.id, body.resolution_note || 'Resubmitted and approved.');
        } else {
          await exec("UPDATE work_jobs SET status='in_qc', quick_report_id=? WHERE id=? AND tenant_id=?", [
            reportId,
            nextJobId,
            s.tenantId,
          ]);
        }
      }

      const resolutionNote = body.resolution_note ? String(body.resolution_note).trim().slice(0, 2000) : null;
      await recordQcEvent({
        tenantId: s.tenantId,
        entityType: 'quick_report',
        entityId: reportId,
        jobId: nextJobId,
        actorUserId: s.user.id,
        action: 'resubmitted_for_qc',
        note: resolutionNote,
      });
      if (canReleaseDirectly) {
        await recordQcEvent({
          tenantId: s.tenantId,
          entityType: 'quick_report',
          entityId: reportId,
          jobId: nextJobId,
          actorUserId: s.user.id,
          action: 'approved',
          note: 'Approved & delivered directly on resubmission.',
        });
      }
      await audit(s.tenantId, s.user.id, 'quick_report.qc_resubmitted', 'quick_report', reportId, { resolutionNote }, s.impersonation?.platformUserId);

      return NextResponse.json({
        ok: true,
        id: reportId,
        status: nextStatus,
        message: canReleaseDirectly
          ? `Quick Report ${reportId} approved and delivered.`
          : `Quick Report ${reportId} resubmitted for QC review.`,
      });
    }

    if (action === 'qc_send_back') {
      if (!s.permissions.has('team:qc.approve')) {
        return NextResponse.json({ error: 'Forbidden: missing permission "team:qc.approve".' }, { status: 403 });
      }
      const reportId = String(body.id || '');
      const note = String(body.note || body.qcNotes || '').trim().slice(0, 2000);
      if (!note) {
        return NextResponse.json({ error: 'Please enter feedback explaining what needs to be revised.' }, { status: 400 });
      }
      const qr = await one<any>(
        `SELECT qr.*, u.name AS author_name, u.email AS author_email
           FROM quick_reports qr
           JOIN users u ON u.id = qr.author_id
          WHERE qr.id=? AND qr.tenant_id=?`,
        [reportId, s.tenantId]
      );
      if (!qr) return NextResponse.json({ error: 'Quick report not found.' }, { status: 404 });
      if (qr.status === 'delivered') {
        return NextResponse.json({ error: 'Delivered reports cannot be sent back.' }, { status: 409 });
      }

      const now = nowSql();
      await exec(
        "UPDATE quick_reports SET status='sent_back', qc_reviewed_by=?, qc_reviewed_at=?, qc_notes=? WHERE id=? AND tenant_id=?",
        [s.user.id, now, note, reportId, s.tenantId]
      );
      if (qr.job_id) {
        await exec(
          "UPDATE work_jobs SET status='sent_back', qc_reviewed_by=?, qc_reviewed_at=?, qc_notes=?, quick_report_id=? WHERE id=? AND tenant_id=? AND status<>'delivered'",
          [s.user.id, now, note, reportId, qr.job_id, s.tenantId]
        );
      }

      await recordQcEvent({
        tenantId: s.tenantId,
        entityType: 'quick_report',
        entityId: reportId,
        jobId: qr.job_id || null,
        actorUserId: s.user.id,
        action: 'sent_back',
        note,
      });
      await audit(s.tenantId, s.user.id, 'quick_report.qc_sent_back', 'quick_report', reportId, { note }, s.impersonation?.platformUserId);

      if (qr.author_email) {
        const tenant = await getTenant(s);
        const verifiedFrom =
          tenant.brand_scopes?.email && tenant.email_sender_verified && tenant.email_sender ? tenant.email_sender : undefined;
        const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
        await sendMail({
          to: qr.author_email,
          fromName: tenant.brand_scopes?.email ? tenant.name : 'The Safety Alchemist',
          fromAddress: verifiedFrom,
          subject: `[Revisions Requested by QC] Quick Report ${reportId} · ${qr.title}`,
          text: `${s.user.name} sent Quick Report "${qr.title}" back for revisions.\n\nQC Feedback:\n${note}\n\nOpen to fix and resubmit:\n${appUrl}/field/quick-report?edit=${reportId}`,
        });
      }

      return NextResponse.json({
        ok: true,
        status: 'sent_back',
        message: `Quick Report ${reportId} sent back to ${qr.author_name} with revision notes.`,
      });
    }

    if (action === 'qc_approve') {
      if (!s.permissions.has('team:qc.approve')) {
        return NextResponse.json({ error: 'Forbidden: missing permission "team:qc.approve".' }, { status: 403 });
      }
      const reportId = String(body.id || '');
      const note = body.note ? String(body.note).trim().slice(0, 2000) : null;
      const qr = await one<any>(
        `SELECT qr.*, u.name AS author_name, u.email AS author_email
           FROM quick_reports qr
           JOIN users u ON u.id = qr.author_id
          WHERE qr.id=? AND qr.tenant_id=?`,
        [reportId, s.tenantId]
      );
      if (!qr) return NextResponse.json({ error: 'Quick report not found.' }, { status: 404 });
      if (qr.status === 'delivered') {
        return NextResponse.json({ error: 'Quick report is already approved and delivered.' }, { status: 409 });
      }

      const now = nowSql();
      await exec(
        "UPDATE quick_reports SET status='delivered', qc_reviewed_by=?, qc_reviewed_at=?, qc_notes=COALESCE(?, qc_notes) WHERE id=? AND tenant_id=?",
        [s.user.id, now, note, reportId, s.tenantId]
      );
      if (qr.job_id) {
        await deliverWorkJob(s.tenantId, qr.job_id, s.user.id, note);
      }

      await recordQcEvent({
        tenantId: s.tenantId,
        entityType: 'quick_report',
        entityId: reportId,
        jobId: qr.job_id || null,
        actorUserId: s.user.id,
        action: 'approved',
        note: note || 'QC approved and delivered.',
      });
      await audit(s.tenantId, s.user.id, 'quick_report.qc_approved', 'quick_report', reportId, { note }, s.impersonation?.platformUserId);

      if (qr.author_email && qr.author_id !== s.user.id) {
        const tenant = await getTenant(s);
        const verifiedFrom =
          tenant.brand_scopes?.email && tenant.email_sender_verified && tenant.email_sender ? tenant.email_sender : undefined;
        const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
        await sendMail({
          to: qr.author_email,
          fromName: tenant.brand_scopes?.email ? tenant.name : 'The Safety Alchemist',
          fromAddress: verifiedFrom,
          subject: `[QC Approved] Quick Report ${reportId} · ${qr.title}`,
          text: `${s.user.name} approved QC and marked Quick Report "${qr.title}" as Delivered.${note ? `\n\nNote: ${note}` : ''}\n\nView deliverable: ${appUrl}/quick-reports/${reportId}/report`,
        });
      }

      return NextResponse.json({
        ok: true,
        status: 'delivered',
        message: `Quick Report ${reportId} approved and marked Delivered.`,
      });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
