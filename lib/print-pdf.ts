// Browser-safe standalone HTML-to-PDF print utility using an isolated offscreen iframe.
// Ensures clicking "Print / Save PDF" prints ONLY the formatted report document—never the console shell/sidebar/controls.

export function escapePrintHtml(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizePdfFilename(name: string): string {
  const cleaned = String(name || 'Safety-Alchemist-Report')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 96) || 'Safety-Alchemist-Report';
}

export function printHtmlDocument(opts: {
  title: string;
  filename: string;
  orientation?: 'portrait' | 'landscape';
  accentColor?: string;
  htmlBody: string;
}): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const orientation = opts.orientation === 'landscape' ? 'landscape' : 'portrait';
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(opts.accentColor || '')) ? String(opts.accentColor) : '#12322A';
  const safeFilename = sanitizePdfFilename(opts.filename || opts.title);
  const safeTitle = escapePrintHtml(opts.title);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapePrintHtml(safeFilename)}</title>
  <style>
    @page { size: letter ${orientation}; margin: 0.45in; }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #1E2A26;
      font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
      font-size: 11px;
      line-height: 1.4;
    }
    .pdf-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 12px;
      margin-bottom: 14px;
      border-bottom: 3px solid ${accent};
    }
    .pdf-brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .pdf-brand img {
      max-height: 36px;
      width: auto;
      display: block;
    }
    .pdf-kicker {
      font-family: "Barlow Condensed", Inter, system-ui, sans-serif;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #5C6863;
    }
    .pdf-title {
      margin: 2px 0 0;
      font-family: Montserrat, Inter, system-ui, sans-serif;
      font-size: 18px;
      font-weight: 800;
      color: #12322A;
      line-height: 1.15;
    }
    .pdf-meta {
      text-align: right;
      font-size: 9.5px;
      color: #44504B;
      line-height: 1.45;
      white-space: nowrap;
    }
    .pdf-badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 4px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      background: ${accent};
      color: #fff;
      margin-bottom: 4px;
    }
    .pdf-kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .pdf-kpi {
      border: 1px solid #DDD6C8;
      border-radius: 6px;
      padding: 9px 11px;
      background: #FBF9F5;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .pdf-kpi-val {
      font-family: Montserrat, Inter, system-ui, sans-serif;
      font-size: 17px;
      font-weight: 800;
      color: #12322A;
      margin-top: 2px;
    }
    .pdf-kpi-sub {
      font-size: 9px;
      color: #5C6863;
      margin-top: 2px;
    }
    .pdf-section {
      margin-bottom: 16px;
    }
    .pdf-section h2 {
      margin: 0 0 7px;
      font-family: Montserrat, Inter, system-ui, sans-serif;
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #12322A;
      padding-bottom: 4px;
      border-bottom: 1px solid #12322A;
      break-after: avoid;
      page-break-after: avoid;
    }
    .pdf-chart {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 10px 12px;
      border: 1px solid #DDD6C8;
      border-radius: 6px;
      background: #fff;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .pdf-bar-row {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .pdf-bar-label {
      display: flex;
      justify-content: space-between;
      font-size: 9.5px;
    }
    .pdf-bar-track {
      height: 12px;
      background: #F2EFE8;
      border: 1px solid #E4DED2;
      display: flex;
      overflow: hidden;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5px;
      page-break-inside: auto;
    }
    thead {
      display: table-header-group;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    th {
      text-align: left;
      background: #12322A;
      color: #F4F1EA;
      padding: 6px 7px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 8.5px;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      border: 1px solid #12322A;
    }
    td {
      padding: 5px 7px;
      border: 1px solid #E4DED2;
      vertical-align: top;
      word-break: break-word;
    }
    tbody tr:nth-child(even) td {
      background: #FBF9F5;
    }
    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .pdf-footer {
      margin-top: 14px;
      padding-top: 8px;
      border-top: 1px solid #12322A;
      display: flex;
      justify-content: space-between;
      font-size: 8.5px;
      color: #5C6863;
      break-inside: avoid;
      page-break-inside: avoid;
    }
  </style>
</head>
<body>
  ${opts.htmlBody}
  <div class="pdf-footer">
    <span>${safeTitle}</span>
    <span>Printed ${escapePrintHtml(new Date().toLocaleString('en-US'))}</span>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = win?.document;
  if (!win || !doc) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const previousParentTitle = document.title;
  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    document.title = previousParentTitle;
    setTimeout(() => iframe.remove(), 250);
  };

  const triggerPrint = () => {
    try {
      document.title = safeFilename;
      doc.title = safeFilename;
      win.focus();
      win.print();
    } finally {
      win.addEventListener('afterprint', cleanup, { once: true });
      setTimeout(cleanup, 3000);
    }
  };

  const imgs = Array.from(doc.images || []);
  if (imgs.length === 0) {
    setTimeout(triggerPrint, 60);
    return;
  }

  let settled = 0;
  let fired = false;
  const finishIfReady = () => {
    if (fired) return;
    settled++;
    if (settled >= imgs.length) {
      fired = true;
      setTimeout(triggerPrint, 40);
    }
  };
  for (const img of imgs) {
    if (img.complete) finishIfReady();
    else {
      img.addEventListener('load', finishIfReady, { once: true });
      img.addEventListener('error', finishIfReady, { once: true });
    }
  }
  setTimeout(() => {
    if (!fired) {
      fired = true;
      triggerPrint();
    }
  }, 800);
}
