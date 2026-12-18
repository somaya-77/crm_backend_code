import ExcelJS from "exceljs";
import { ExportRow } from "../utility/types";
import { TIER_LABEL } from "../utility/constance";

// Header styling shared by export + template .xlsx
function styleHeader(ws: ExcelJS.Worksheet) {
  const header = ws.getRow(1);
  header.height = 26;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 12 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2563EB" } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = { bottom: { style: "thin", color: { argb: "FF1E40AF" } } };
  });
}

export function buildExportWorkbook(rows: ExportRow[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "CRM";
  wb.created = new Date();

  const ws = wb.addWorksheet("Customers", {
    views: [{ state: "frozen", ySplit: 1, rightToLeft: true }] // frozen header + RTL for Arabic
  });

  ws.columns = [
    { header: "الاسم", key: "fullName", width: 28 },
    { header: "الموبايل", key: "phone", width: 18, style: { numFmt: "@" } }, // text, keeps leading zero
    { header: "الإيميل", key: "email", width: 28 },
    { header: "الشركة", key: "company", width: 22 },
    { header: "المدينة", key: "city", width: 16 },
    { header: "التصنيف", key: "tier", width: 12 },
    { header: "إجمالي المشتريات", key: "totalPurchases", width: 18, style: { numFmt: "#,##0.00" } },
    { header: "عدد الفواتير", key: "invoiceCount", width: 14 },
    { header: "المسؤول", key: "agent", width: 18 },
    { header: "تاريخ الإضافة", key: "createdAt", width: 16, style: { numFmt: "yyyy-mm-dd" } }
  ];

  for (const c of rows) {
    ws.addRow({
      fullName: c.fullName,
      phone: c.phone,
      email: c.email ?? "",
      company: c.company ?? "",
      city: c.city ?? "",
      tier: TIER_LABEL[String(c.tier)] ?? String(c.tier ?? ""),
      totalPurchases: Number(c.totalPurchases ?? 0),
      invoiceCount: Number(c.invoiceCount ?? 0),
      agent: c.assignedAgent?.name ?? "",
      createdAt: c.createdAt
    });
  }

  styleHeader(ws);
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };
  return wb;
}

export function buildTemplateWorkbook() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Template", { views: [{ state: "frozen", ySplit: 1, rightToLeft: true }] });

  ws.columns = [
    { header: "الاسم", key: "fullName", width: 28 },
    { header: "الموبايل", key: "phone", width: 18, style: { numFmt: "@" } },
    { header: "الإيميل", key: "email", width: 28 },
    { header: "الشركة", key: "company", width: 22 },
    { header: "المدينة", key: "city", width: 16 },
    { header: "الرصيد الافتتاحي", key: "openingBalance", width: 18, style: { numFmt: "#,##0.00" } }
  ];

  styleHeader(ws);
  return wb;
}
