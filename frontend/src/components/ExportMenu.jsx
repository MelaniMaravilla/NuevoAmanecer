import { useState } from 'react';

const BRAND = {
  blue: '#00aeef',
  navy: '#075985',
  deep: '#073b5c',
  yellow: '#ffcb05',
  pale: '#eaf7fc',
  ink: '#163047',
  muted: '#60798c'
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cellValue(column, row, mode) {
  const accessor = mode === 'pdf' ? column.pdfValue ?? column.value : column.excelValue ?? column.value;
  return typeof accessor === 'function' ? accessor(row) : row[accessor];
}

function safeExcelValue(value) {
  return typeof value === 'string' && /^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? `'${value}` : value;
}

function generatedAt() {
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'long',
    timeStyle: 'short'
  }).format(new Date());
}

function safeFilename(value) {
  return String(value || 'reporte-nuevo-amanecer')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'reporte-nuevo-amanecer';
}

function brandMark() {
  return `<svg class="brand-mark" viewBox="0 0 64 64" role="img" aria-label="Nuevo Amanecer">
    <circle cx="32" cy="32" r="29" fill="#075985"/>
    <circle cx="32" cy="32" r="22" fill="#00aeef"/>
    <circle cx="32" cy="32" r="11" fill="#ffcb05"/>
  </svg>`;
}

function reportMetadata(rowCount, generated) {
  return `
    <div class="report-meta">
      <div class="meta-card"><span>REGISTROS</span><strong>${rowCount.toLocaleString('es-MX')}</strong></div>
      <div class="meta-card"><span>GENERADO</span><strong>${escapeHtml(generated)}</strong></div>
      <div class="meta-card"><span>ORIGEN</span><strong>Panel administrativo</strong></div>
    </div>`;
}

function pdfStyles(wide) {
  return `
    *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{margin:0;background:#edf3f6;color:${BRAND.ink};font:12px/1.45 "Segoe UI",Arial,sans-serif}
    .sheet{max-width:1440px;margin:28px auto;padding:34px 38px;background:#fff;border-top:8px solid ${BRAND.blue};box-shadow:0 12px 40px #073b5c1c}
    .brand-row{display:flex;align-items:center;gap:14px;padding-bottom:20px;border-bottom:1px solid #d9e7ee}
    .brand-mark{width:48px;height:48px;flex:0 0 auto}.brand-name{font-size:16px;font-weight:800;letter-spacing:.14em;color:${BRAND.deep}}
    .brand-caption{display:block;margin-top:3px;color:${BRAND.muted};font-size:9px;font-weight:700;letter-spacing:.19em;text-transform:uppercase}
    .report-badge{margin-left:auto;padding:7px 11px;border:1px solid ${BRAND.blue};border-radius:99px;color:${BRAND.navy};font-size:9px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}
    .title-block{padding:24px 0 17px}.eyebrow{margin:0 0 6px;color:${BRAND.navy};font-size:9px;font-weight:800;letter-spacing:.17em;text-transform:uppercase}
    h1{margin:0;color:${BRAND.deep};font-size:27px;line-height:1.15;letter-spacing:-.03em}.intro{margin:7px 0 0;color:${BRAND.muted};font-size:11px}
    .report-meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:4px 0 20px}
    .meta-card{min-height:58px;padding:10px 13px;border:1px solid #dbe8ef;border-radius:8px;background:#f5fafc}
    .meta-card span{display:block;color:${BRAND.muted};font-size:8px;font-weight:800;letter-spacing:.13em}
    .meta-card strong{display:block;margin-top:4px;color:${BRAND.deep};font-size:12px;font-weight:700}
    .table-wrap{overflow:hidden;border:1px solid #d8e5eb;border-radius:8px}
    table{width:100%;border-collapse:collapse;${wide ? 'font-size:9px' : 'font-size:10px'}}
    thead{display:table-header-group}th{padding:10px 9px;background:${BRAND.deep};color:#fff;text-align:left;font-size:8px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
    td{padding:8px 9px;border-bottom:1px solid #e5edf1;vertical-align:top;overflow-wrap:anywhere}
    tbody tr:nth-child(even){background:${BRAND.pale}}tbody tr:last-child td{border-bottom:0}
    .report-footer{display:flex;justify-content:space-between;gap:18px;margin-top:17px;padding-top:10px;border-top:2px solid ${BRAND.yellow};color:${BRAND.muted};font-size:8px}
    .report-footer strong{color:${BRAND.navy};letter-spacing:.1em}
    @page{size:landscape;margin:12mm}@media print{body{background:#fff}.sheet{max-width:none;margin:0;padding:8px 0;border-top-width:5px;box-shadow:none}.title-block{padding-top:17px}.report-meta{margin-bottom:14px}.table-wrap{overflow:visible}tr{break-inside:avoid}a{color:inherit;text-decoration:none}}
    @media screen and (max-width:700px){.sheet{margin:0;padding:20px}.report-meta{grid-template-columns:1fr}h1{font-size:22px}}
  `;
}

function renderPdfTable(columns, rows) {
  const header = columns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join('');
  const body = rows.map((row) => `<tr>${columns.map((column) =>
    `<td>${escapeHtml(cellValue(column, row, 'pdf'))}</td>`
  ).join('')}</tr>`).join('');
  return `<div class="table-wrap"><table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function printPdf({ title, columns, rows }) {
  const printWindow = window.open('', '_blank', 'width=1200,height=850');
  if (!printWindow) {
    window.alert('Permite las ventanas emergentes para generar el reporte PDF.');
    return;
  }
  const generated = generatedAt();
  const documentTitle = escapeHtml(title);
  const wide = columns.length > 8;
  printWindow.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${documentTitle} · Nuevo Amanecer</title><style>${pdfStyles(wide)}</style></head><body>
    <main class="sheet">
      <header class="brand-row">${brandMark()}<div><div class="brand-name">NUEVO AMANECER</div><span class="brand-caption">Gestión de gasto descontable</span></div><span class="report-badge">Reporte operativo</span></header>
      <section class="title-block"><p class="eyebrow">Panel administrativo · Informe</p><h1>${documentTitle}</h1><p class="intro">Información organizada para consulta, seguimiento y archivo.</p></section>
      ${reportMetadata(rows.length, generated)}
      ${renderPdfTable(columns, rows)}
      <footer class="report-footer"><strong>NUEVO AMANECER</strong><span>Documento interno · ${rows.length.toLocaleString('es-MX')} ${rows.length === 1 ? 'registro' : 'registros'}</span><span>Generado el ${escapeHtml(generated)}</span></footer>
    </main>
    <script>window.onload=()=>{window.focus();window.print()}</script></body></html>`);
  printWindow.document.close();
}

function excelCell(column, row) {
  const value = safeExcelValue(cellValue(column, row, 'excel'));
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<td x:num="${value}" class="numeric">${value}</td>`;
  }
  return `<td x:str="${escapeHtml(value)}">${escapeHtml(value)}</td>`;
}

function excelDocument({ title, columns, rows, generated }) {
  const span = Math.max(columns.length, 1);
  const header = columns.map((column) => `<td>${escapeHtml(column.label)}</td>`).join('');
  const body = rows.map((row, index) => `<tr class="data-row ${index % 2 ? 'alt' : ''}">${columns.map((column) => excelCell(column, row)).join('')}</tr>`).join('');
  return `<!doctype html><html xmlns:x="urn:schemas-microsoft-com:office:excel" lang="es"><head><meta charset="utf-8" />
    <meta name="ProgId" content="Excel.Sheet" /><title>${escapeHtml(title)} · Nuevo Amanecer</title>
    <style>
      body{font-family:Calibri,Arial,sans-serif;color:${BRAND.ink};background:#fff}
      table{border-collapse:collapse;width:100%;mso-displayed-decimal-separator:".";mso-displayed-thousand-separator:","}
      td{padding:8px 10px;border:1px solid #d4e3eb;vertical-align:middle}
      .brand td{background:${BRAND.deep};color:#fff;font-size:18pt;font-weight:bold;letter-spacing:2px;padding:17px 14px;border:0;border-bottom:5px solid ${BRAND.yellow}}
      .subtitle td{background:${BRAND.blue};color:#fff;font-size:9pt;font-weight:bold;letter-spacing:1px;padding:8px 14px;border:0}
      .title td{color:${BRAND.deep};font-size:20pt;font-weight:bold;padding:22px 14px 6px;border:0}
      .description td{color:${BRAND.muted};font-size:10pt;padding:0 14px 15px;border:0}
      .metadata td{background:#f0f8fb;color:${BRAND.navy};font-size:10pt;font-weight:bold;padding:10px 14px;border:0;border-top:1px solid #d4e3eb}
      .column-head td{background:${BRAND.deep};color:#fff;font-size:9pt;font-weight:bold;text-transform:uppercase;letter-spacing:.6px;padding:10px;border-color:${BRAND.deep}}
      .data-row td{font-size:10pt}.data-row.alt td{background:${BRAND.pale}}.numeric{text-align:right;mso-number-format:"#,##0.00"}
      .footer td{color:${BRAND.muted};font-size:9pt;padding:14px;border:0;border-top:3px solid ${BRAND.yellow}}
    </style></head><body><table>
      <tr class="brand"><td colspan="${span}">NUEVO AMANECER</td></tr>
      <tr class="subtitle"><td colspan="${span}">GESTIÓN DE GASTO DESCONTABLE · REPORTE OPERATIVO</td></tr>
      <tr class="title"><td colspan="${span}">${escapeHtml(title)}</td></tr>
      <tr class="description"><td colspan="${span}">Documento de consulta y seguimiento del panel administrativo.</td></tr>
      <tr class="metadata"><td colspan="${span}">REGISTROS: ${rows.length.toLocaleString('es-MX')} &nbsp;&nbsp; | &nbsp;&nbsp; GENERADO: ${escapeHtml(generated)}</td></tr>
      <tr><td colspan="${span}" style="height:14px;border:0"></td></tr>
      <tr class="column-head">${header}</tr>${body}
      <tr class="footer"><td colspan="${span}">NUEVO AMANECER · Documento interno · ${rows.length.toLocaleString('es-MX')} ${rows.length === 1 ? 'registro' : 'registros'}</td></tr>
    </table></body></html>`;
}

function downloadExcel({ title, filename, columns, rows }) {
  const html = excelDocument({ title, columns, rows, generated: generatedAt() });
  const blob = new Blob(['\ufeff', html], { type: 'application/vnd.ms-excel;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeFilename(filename)}.xls`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ExportMenu({ title, filename, columns, rows = [] }) {
  const [open, setOpen] = useState(false);
  const usableRows = rows || [];

  function run(action) {
    setOpen(false);
    const options = { title, filename, columns, rows: usableRows };
    if (action === 'pdf') printPdf(options);
    else downloadExcel(options);
  }

  return (
    <div className="export-menu">
      <button
        className="btn secondary"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!usableRows.length}
        onClick={() => setOpen((value) => !value)}
      >
        Exportar
      </button>
      {open && (
        <div className="export-options" role="menu" aria-label={`Exportar ${title}`}>
          <button type="button" role="menuitem" onClick={() => run('pdf')}>PDF</button>
          <button type="button" role="menuitem" onClick={() => run('excel')}>Excel (.xls)</button>
        </div>
      )}
    </div>
  );
}
