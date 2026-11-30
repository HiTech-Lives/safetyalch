import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { q, exec, audit } from '@/lib/db';
import { requireApiSession, can, apiErrorResponse } from '@/lib/session';
import {
  executeCombinatorialReport,
  formatReportCsv,
  formatReportExcelXml,
} from '@/lib/report-engine';
import { REPORT_SUBJECTS, ReportSubjectKey } from '@/lib/report-catalog';

function cleanDownloadSlug(name: string): string {
  return String(name || 'safety-alchemist-report')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'safety-alchemist-report';
}

export async function POST(req: Request) {
  try {
    const s = await requireApiSession(req, 'team:reports.view');
    const body = await req.json();
    const { action } = body as { action: string };

    if (action === 'run_report') {
      const result = await executeCombinatorialReport(s, body.spec || {});
      return NextResponse.json({ ok: true, result });
    }

    if (action === 'export_csv') {
      const result = await executeCombinatorialReport(s, body.spec || {});
      const csv = formatReportCsv(result);
      const slug = cleanDownloadSlug(body.filename || result.subject);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="${slug}-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    if (action === 'export_excel') {
      const result = await executeCombinatorialReport(s, body.spec || {});
      const title = String(body.title || result.subjectLabel).slice(0, 120);
      const xml = formatReportExcelXml(result, title);
      const slug = cleanDownloadSlug(body.filename || result.subject);
      return new NextResponse(xml, {
        status: 200,
        headers: {
          'content-type': 'application/vnd.ms-excel; charset=utf-8',
          'content-disposition': `attachment; filename="${slug}-${new Date().toISOString().slice(0, 10)}.xls"`,
        },
      });
    }

    if (action === 'save_preset') {
      if (!can.useCustomReportBuilder(s)) {
        return NextResponse.json({ error: 'Missing team:reports.custom_builder permission.' }, { status: 403 });
      }
      const name = String(body.name || '').trim().slice(0, 180);
      const description = String(body.description || '').trim().slice(0, 380) || null;
      const subjectArea = String(body.spec?.subject || 'members_aging') as ReportSubjectKey;
      if (!name || !REPORT_SUBJECTS[subjectArea]) {
        return NextResponse.json({ error: 'Preset name and valid subject area are required.' }, { status: 400 });
      }
      const isShared = body.isShared && can.shareReports(s) ? 1 : 0;
      const id = 'srp-' + randomUUID().slice(0, 12);
      await q(
        `INSERT INTO saved_reports (id, tenant_id, created_by, name, description, subject_area, config_json, is_shared)
         VALUES (?,?,?,?,?,?,?,?)`,
        [id, s.tenantId, s.user.id, name, description, subjectArea, JSON.stringify(body.spec || {}), isShared]
      );
      await audit(s.tenantId, s.user.id, 'report.preset_saved', 'saved_report', id, { name, subjectArea, isShared });
      return NextResponse.json({ ok: true, id, message: `Saved report preset "${name}".` });
    }

    if (action === 'delete_preset') {
      const presetId = String(body.presetId || '').trim();
      const isAdmin = s.role === 'owner' || s.role === 'admin' || can.shareReports(s);
      if (isAdmin) {
        await exec('DELETE FROM saved_reports WHERE id=? AND tenant_id=?', [presetId, s.tenantId]);
      } else {
        await exec('DELETE FROM saved_reports WHERE id=? AND tenant_id=? AND created_by=?', [presetId, s.tenantId, s.user.id]);
      }
      return NextResponse.json({ ok: true, message: 'Removed saved preset.' });
    }

    return NextResponse.json({ error: 'Unknown reports action.' }, { status: 400 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
