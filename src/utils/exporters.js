// src/utils/exporters.js
import * as XLSX from "xlsx";

/**
 * Xuất dữ liệu dạng mảng object ra file Excel (.xlsx)
 */
export function exportToExcel(rows, fileName = "bao-cao", sheetName = "Sheet1") {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("Không có dữ liệu để xuất Excel.");
  }
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  XLSX.writeFile(workbook, `${fileName}.xlsx`);
}

/**
 * In / Xuất PDF tiếng Việt sắc nét thông qua cửa sổ in HTML chuẩn Unicode
 */
export function exportToPrintablePDF({ title, subtitle = "", columns = [], rows = [] }) {
  const win = window.open("", "_blank", "width=1024,height=768");
  if (!win) {
    throw new Error("Trình duyệt đã chặn cửa sổ bật lên (popup). Vui lòng cho phép popup để xuất PDF.");
  }

  const headerHtml = columns
    .map(
      (c) =>
        `<th style="text-align:${c.align || "left"};border:1px solid #cbd5e1;padding:6px 8px;background:#f1f5f9;">${escapeHtml(
          c.label
        )}</th>`
    )
    .join("");

  const bodyHtml = rows
    .map(
      (row) =>
        `<tr>${columns
          .map(
            (c) =>
              `<td style="text-align:${c.align || "left"};border:1px solid #e2e8f0;padding:5px 8px;">${escapeHtml(
                row[c.key] ?? "—"
              )}</td>`
          )
          .join("")}</tr>`
    )
    .join("");

  win.document.write(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 20px; font-size: 12px; }
    h1 { margin: 0 0 4px 0; font-size: 20px; }
    p { margin: 0 0 12px 0; color: #475569; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:12px;">
    <button onclick="window.print()" style="padding:8px 14px;background:#2563eb;color:#fff;border:none;border-radius:6px;cursor:pointer;">In / Lưu PDF</button>
  </div>
  <h1>${escapeHtml(title)}</h1>
  ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ""}
  <table>
    <thead><tr>${headerHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
</body>
</html>`);
  win.document.close();
  win.focus();
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
