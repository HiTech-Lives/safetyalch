import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { requireApiSession, can, apiErrorResponse } from '@/lib/session';
import { q, one, audit, nowSql } from '@/lib/db';
import { assertMemberInTenant, assertSiteInTenant } from '@/lib/acl';
import { crewIds, listCrmNotes } from '@/lib/queries';
import { validateAndStoreUpload } from '@/lib/security';

const VALID_CATEGORIES = new Set([
  'pre_visit_brief',
  'site_access_gate',
  'phone_call',
  'email',
  'physical_visit',
  'virtual_meeting',
  'qc_coaching',
  'risk_alert',
  'underwriting',
  'broker_touchpoint',
  'historical_log',
]);

async function assertMemberAccessForCrm(tenantId: string, memberId: string, crew: string[] | null) {
  await assertMemberInTenant(tenantId, memberId);
  if (crew) {
    const assigned = await one<{ member_id: string }>(
      `SELECT member_id FROM member_assignments WHERE member_id=? AND user_id IN (${crew.map(() => '?').join(',')}) LIMIT 1`,
      [memberId, ...crew]
    );
    if (!assigned) {
      throw new Error('You do not have access to this Member account.');
    }
  }
}

export async function GET(req: Request) {
  try {
    const s = await requireApiSession();
    const url = new URL(req.url);
    const notes = await listCrmNotes(s, {
      memberId: url.searchParams.get('memberId') || undefined,
      siteId: url.searchParams.get('siteId') || undefined,
      category: url.searchParams.get('category') || undefined,
      pinnedOnly: url.searchParams.get('pinned') === '1',
    });
    return NextResponse.json({ notes });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const s = await requireApiSession(req);
    const contentType = req.headers.get('content-type') || '';

    // Handle single-step multipart form (Note + Drag & Drop File Attachments)
    if (contentType.includes('multipart/form-data')) {
      if (!can.manageCrm(s)) {
        return NextResponse.json({ error: 'Missing team:crm.manage permission.' }, { status: 403 });
      }
      const fd = await req.formData();
      const action = String(fd.get('action') || 'create_note');
      if (action !== 'create_note') {
        return NextResponse.json({ error: 'Unsupported multipart action.' }, { status: 400 });
      }

      const memberId = String(fd.get('memberId') || '').trim();
      const siteId = String(fd.get('siteId') || '').trim() || null;
      const visitId = String(fd.get('visitId') || '').trim() || null;
      const jobId = String(fd.get('jobId') || '').trim() || null;
      const inspectionId = String(fd.get('inspectionId') || '').trim() || null;
      const parentNoteId = String(fd.get('parentNoteId') || '').trim() || null;
      const department = String(fd.get('department') || 'Risk Management').trim().slice(0, 80);
      const rawCategory = String(fd.get('category') || 'pre_visit_brief');
      const category = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'pre_visit_brief';
      const visibility = fd.get('visibility') === 'internal_admin_qc' ? 'internal_admin_qc' : 'field_and_office';
      const subject = String(fd.get('subject') || '').trim().slice(0, 220);
      const bodyText = String(fd.get('body') || '').trim();
      const pinForNextVisit = fd.get('pinForNextVisit') === 'true' || fd.get('pinForNextVisit') === '1' ? 1 : 0;
      const rawActDate = String(fd.get('activityDate') || '').trim();
      const activityDate = rawActDate
        ? rawActDate.replace('T', ' ').slice(0, 19).padEnd(19, ':00').slice(0, 19)
        : nowSql();
      const followUpDueOn = String(fd.get('followUpDueOn') || '').trim() || null;

      let flags: string[] = [];
      const flagsRaw = fd.get('flags');
      if (typeof flagsRaw === 'string' && flagsRaw.trim()) {
        try {
          const parsed = JSON.parse(flagsRaw);
          if (Array.isArray(parsed)) flags = parsed.map(x => String(x).trim()).filter(Boolean);
        } catch {
          flags = flagsRaw.split(',').map(x => x.trim()).filter(Boolean);
        }
      }

      if (!memberId || !subject || !bodyText) {
        return NextResponse.json({ error: 'Member, subject, and note body are required.' }, { status: 400 });
      }
      if (visibility === 'internal_admin_qc' && !can.viewInternalNotes(s)) {
        return NextResponse.json({ error: 'Missing team:crm.internal_notes permission.' }, { status: 403 });
      }

      const crew = await crewIds(s);
      await assertMemberAccessForCrm(s.tenantId, memberId, crew);
      if (siteId) {
        const site = await assertSiteInTenant(s.tenantId, siteId);
        if (site && site.member_id !== memberId) {
          return NextResponse.json({ error: 'Selected site does not belong to this Member.' }, { status: 400 });
        }
      }

      let customLabels: string[] = [];
      const labelsRaw = fd.get('attachmentLabels');
      if (typeof labelsRaw === 'string' && labelsRaw.trim()) {
        try {
          const parsed = JSON.parse(labelsRaw);
          if (Array.isArray(parsed)) customLabels = parsed.map(x => String(x || '').trim());
        } catch {
          customLabels = [];
        }
      }

      const files = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
      const uploadedItems: { fileId: string; displayName: string }[] = [];

      const noteId = 'crm-' + randomUUID().slice(0, 12);
      await q(
        `INSERT INTO crm_notes
          (id, tenant_id, member_id, site_id, visit_id, job_id, inspection_id, parent_note_id,
           author_user_id, department, category, visibility, subject, body, flags_json,
           pin_for_next_visit, activity_date, follow_up_due_on)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          noteId,
          s.tenantId,
          memberId,
          siteId,
          visitId,
          jobId,
          inspectionId,
          parentNoteId,
          s.user.id,
          department,
          category,
          visibility,
          subject,
          bodyText,
          JSON.stringify(flags),
          pinForNextVisit,
          activityDate,
          followUpDueOn,
        ]
      );

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const stored = await validateAndStoreUpload(f, s.tenantId, {
          maxBytes: 10 * 1024 * 1024,
          allowPdf: true,
        });
        const displayName = (customLabels[i] || f.name || `attachment.${stored.ext}`).slice(0, 255);
        await q(
          `INSERT INTO stored_files (id, tenant_id, member_id, inspection_id, crm_note_id, storage_backend, mime_type, byte_size, disk_path, original_name, uploaded_by_user)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [
            stored.fileId,
            s.tenantId,
            memberId,
            inspectionId,
            noteId,
            stored.storageBackend,
            stored.mimeType,
            stored.byteSize,
            stored.diskPath,
            displayName,
            s.user.id,
          ]
        );
        await q(
          `INSERT INTO crm_note_attachments (id, tenant_id, crm_note_id, stored_file_id, display_name)
           VALUES (?,?,?,?,?)`,
          ['cna-' + randomUUID().slice(0, 12), s.tenantId, noteId, stored.fileId, displayName]
        );
        uploadedItems.push({ fileId: stored.fileId, displayName });
      }

      await audit(
        s.tenantId,
        s.user.id,
        'crm_note.created',
        'crm_note',
        noteId,
        { memberId, siteId, category, visibility, attachments: uploadedItems.length },
        s.impersonation?.platformUserId
      );

      return NextResponse.json({
        ok: true,
        noteId,
        attachments: uploadedItems,
        message: `CRM note "${subject}" saved${uploadedItems.length ? ` with ${uploadedItems.length} attachment(s)` : ''}.`,
      });
    }

    // Handle JSON actions
    const body = await req.json();
    const { action } = body as { action: string };

    if (action === 'create_note') {
      if (!can.manageCrm(s)) {
        return NextResponse.json({ error: 'Missing team:crm.manage permission.' }, { status: 403 });
      }
      const memberId = String(body.memberId || '').trim();
      const siteId = body.siteId ? String(body.siteId).trim() : null;
      const visitId = body.visitId ? String(body.visitId).trim() : null;
      const jobId = body.jobId ? String(body.jobId).trim() : null;
      const inspectionId = body.inspectionId ? String(body.inspectionId).trim() : null;
      const parentNoteId = body.parentNoteId ? String(body.parentNoteId).trim() : null;
      const department = String(body.department || 'Risk Management').trim().slice(0, 80);
      const category = VALID_CATEGORIES.has(body.category) ? body.category : 'pre_visit_brief';
      const visibility = body.visibility === 'internal_admin_qc' ? 'internal_admin_qc' : 'field_and_office';
      const subject = String(body.subject || '').trim().slice(0, 220);
      const bodyText = String(body.body || '').trim();
      const flags = Array.isArray(body.flags) ? body.flags.map((x: unknown) => String(x).trim()).filter(Boolean) : [];
      const pinForNextVisit = body.pinForNextVisit ? 1 : 0;
      const activityDate = body.activityDate
        ? String(body.activityDate).replace('T', ' ').slice(0, 19)
        : nowSql();
      const followUpDueOn = body.followUpDueOn ? String(body.followUpDueOn).slice(0, 10) : null;

      if (!memberId || !subject || !bodyText) {
        return NextResponse.json({ error: 'Member, subject, and body are required.' }, { status: 400 });
      }
      if (visibility === 'internal_admin_qc' && !can.viewInternalNotes(s)) {
        return NextResponse.json({ error: 'Missing team:crm.internal_notes permission.' }, { status: 403 });
      }

      const crew = await crewIds(s);
      await assertMemberAccessForCrm(s.tenantId, memberId, crew);
      if (siteId) await assertSiteInTenant(s.tenantId, siteId);

      const noteId = 'crm-' + randomUUID().slice(0, 12);
      await q(
        `INSERT INTO crm_notes
          (id, tenant_id, member_id, site_id, visit_id, job_id, inspection_id, parent_note_id,
           author_user_id, department, category, visibility, subject, body, flags_json,
           pin_for_next_visit, activity_date, follow_up_due_on)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          noteId,
          s.tenantId,
          memberId,
          siteId,
          visitId,
          jobId,
          inspectionId,
          parentNoteId,
          s.user.id,
          department,
          category,
          visibility,
          subject,
          bodyText,
          JSON.stringify(flags),
          pinForNextVisit,
          activityDate,
          followUpDueOn,
        ]
      );
      await audit(
        s.tenantId,
        s.user.id,
        'crm_note.created',
        'crm_note',
        noteId,
        { memberId, siteId, category, visibility },
        s.impersonation?.platformUserId
      );
      return NextResponse.json({ ok: true, noteId, message: 'CRM note added.' });
    }

    if (action === 'toggle_pin') {
      if (!can.manageCrm(s)) {
        return NextResponse.json({ error: 'Missing team:crm.manage permission.' }, { status: 403 });
      }
      const noteId = String(body.noteId || '');
      const existing = await one<any>('SELECT * FROM crm_notes WHERE id=? AND tenant_id=?', [noteId, s.tenantId]);
      if (!existing) return NextResponse.json({ error: 'Note not found.' }, { status: 404 });
      if (existing.visibility === 'internal_admin_qc' && !can.viewInternalNotes(s)) {
        return NextResponse.json({ error: 'Restricted internal note.' }, { status: 403 });
      }
      const nextPin = existing.pin_for_next_visit ? 0 : 1;
      await q('UPDATE crm_notes SET pin_for_next_visit=? WHERE id=? AND tenant_id=?', [nextPin, noteId, s.tenantId]);
      return NextResponse.json({ ok: true, pin_for_next_visit: nextPin });
    }

    if (action === 'complete_followup') {
      if (!can.manageCrm(s)) {
        return NextResponse.json({ error: 'Missing team:crm.manage permission.' }, { status: 403 });
      }
      const noteId = String(body.noteId || '');
      await q('UPDATE crm_notes SET follow_up_completed_at=? WHERE id=? AND tenant_id=?', [nowSql(), noteId, s.tenantId]);
      return NextResponse.json({ ok: true });
    }

    if (action === 'create_flag') {
      if (!can.createMember(s) && !can.manageTaxonomy(s)) {
        return NextResponse.json({ error: 'Missing permission to create CRM flags.' }, { status: 403 });
      }
      const code = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40);
      const label = String(body.label || '').trim().slice(0, 120);
      const color = /^#[0-9a-f]{6}$/i.test(String(body.color || '')) ? String(body.color) : '#4b2454';
      const isPreVisitAlert = body.isPreVisitAlert ? 1 : 0;
      if (!code || !label) return NextResponse.json({ error: 'Flag code and label are required.' }, { status: 400 });

      const id = 'cnf-' + randomUUID().slice(0, 10);
      await q(
        `INSERT INTO crm_note_flags (id, tenant_id, code, label, color, is_pre_visit_alert, is_active, sort_order)
         VALUES (?,?,?,?,?,?,1,50)
         ON DUPLICATE KEY UPDATE label=VALUES(label), color=VALUES(color), is_pre_visit_alert=VALUES(is_pre_visit_alert), is_active=1`,
        [id, s.tenantId, code, label, color, isPreVisitAlert]
      );
      return NextResponse.json({ ok: true, message: `CRM flag ${code} saved.` });
    }

    if (action === 'upsert_contact') {
      if (!can.createMember(s) && !can.manageCrm(s)) {
        return NextResponse.json({ error: 'Missing permission to edit Member contacts.' }, { status: 403 });
      }
      const memberId = String(body.memberId || '').trim();
      await assertMemberInTenant(s.tenantId, memberId);
      const contactId = body.contactId ? String(body.contactId) : null;
      const name = String(body.name || '').trim().slice(0, 160);
      const email = String(body.email || '').trim().toLowerCase().slice(0, 190);
      const phone = String(body.phone || '').trim().slice(0, 60) || null;
      const title = String(body.title || '').trim().slice(0, 120) || null;
      const isPrimary = body.isPrimary ? 1 : 0;
      const tags = Array.isArray(body.tags)
        ? body.tags.map((x: unknown) => String(x).trim()).filter(Boolean)
        : String(body.tags || '').split(',').map((x: string) => x.trim()).filter(Boolean);

      if (!name || !email) return NextResponse.json({ error: 'Contact name and email are required.' }, { status: 400 });

      if (isPrimary) {
        await q('UPDATE member_contacts SET is_primary=0 WHERE member_id=?', [memberId]);
      }
      if (contactId) {
        await q(
          'UPDATE member_contacts SET name=?, email=?, phone=?, title=?, tags_json=?, is_primary=? WHERE id=? AND member_id=?',
          [name, email, phone, title, JSON.stringify(tags), isPrimary, contactId, memberId]
        );
      } else {
        await q(
          'INSERT INTO member_contacts (id, member_id, name, email, phone, title, tags_json, is_primary) VALUES (?,?,?,?,?,?,?,?)',
          ['c-' + randomUUID().slice(0, 10), memberId, name, email, phone, title, JSON.stringify(tags), isPrimary]
        );
      }
      return NextResponse.json({ ok: true, message: `Saved contact ${name}.` });
    }

    return NextResponse.json({ error: 'Unknown CRM action.' }, { status: 400 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
