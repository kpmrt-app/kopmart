// Ekspor Excel dan PDF dengan susunan yang sama. Pustaka dimuat hanya saat dipakai.
const CDN = "https://cdn.jsdelivr.net/npm/";
const LIB = {
  excel: [`${CDN}exceljs@4.4.0/dist/exceljs.min.js`],
  pdf: [`${CDN}jspdf@4.2.1/dist/jspdf.umd.min.js`, `${CDN}jspdf-autotable@5.0.9/dist/jspdf.plugin.autotable.min.js`]
};
const loaded = {};
const script = (src) => (loaded[src] ??= new Promise((resolve, reject) => {
  const node = Object.assign(document.createElement("script"), { src, onload: resolve });
  node.onerror = () => { delete loaded[src]; node.remove(); reject(new Error("Pustaka ekspor gagal dimuat. Periksa koneksi internet.")); };
  document.head.append(node);
}));
export const load = async (kind) => { for (const src of LIB[kind]) await script(src); };

const COMPANY = "CV KOPMART";
const NAVY = [11, 74, 139];
export const picture = (file) => fetch(file).then((r) => r.blob()).then((blob) => new Promise((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.readAsDataURL(blob);
}));
const logo = () => picture("logo.png");
const printedAt = () => new Date().toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" });
const format = (cents) => {
  if (cents === null || cents === undefined) return "";
  const n = Math.round(cents / 100);
  if (!n) return "-";
  return n < 0 ? `(${Math.abs(n).toLocaleString("id-ID")})` : n.toLocaleString("id-ID");
};
const save = (data, type, name) => {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([data], { type })), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

/**
 * doc = { file, report, period, sections: [{ sheet, title, head, textColumns, rows: [{ cells, style, indent }] }] }
 * Sel angka berisi nilai dalam sen. textColumns = jumlah kolom teks di sisi kiri. style: "title" | "total" | "".
 */
export async function exportExcel(doc) {
  await load("excel");
  const book = new window.ExcelJS.Workbook();
  book.creator = COMPANY;
  const image = book.addImage({ base64: await logo(), extension: "png" });
  const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  const thin = (argb) => ({ style: "thin", color: { argb } });

  for (const section of doc.sections) {
    const text = section.textColumns ?? 1, width = section.head.length;
    const sheet = book.addWorksheet(section.sheet, {
      views: [{ state: "frozen", xSplit: text, ySplit: 7, showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: width <= 3 ? "portrait" : "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "7:7",
        margins: { left: 0.35, right: 0.35, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } },
      headerFooter: { oddFooter: `&L&8${COMPANY} | ${doc.report}&R&8Halaman &P dari &N` }
    });
    section.head.forEach((_, i) => {
      const longest = Math.max(...section.rows.map((r) => (i < text ? String(r.cells[i] ?? "").length : 0)), 0);
      sheet.getColumn(i + 1).width = i >= text ? 17 : width === text ? 30 : Math.min(58, Math.max(14, longest + 4));
    });
    sheet.addImage(image, { tl: { col: 0, row: 0.15 }, ext: { width: 165, height: 44 } });
    [1, 2, 3].forEach((n) => (sheet.getRow(n).height = 16));
    const heading = (row, value, font) => {
      sheet.mergeCells(row, 1, row, width);
      const cell = sheet.getCell(row, 1);
      cell.value = value;
      cell.font = { name: "Calibri", ...font };
      cell.alignment = { horizontal: "right" };
    };
    heading(1, COMPANY, { bold: true, size: 15, color: { argb: "FF0B4A8B" } });
    heading(2, `${doc.report}: ${section.title}`, { bold: true, size: 12 });
    heading(3, `${doc.period} | Dinyatakan dalam Rupiah`, { italic: true, size: 10, color: { argb: "FF647488" } });
    for (let c = 1; c <= width; c++) sheet.getCell(5, c).border = { top: { style: "medium", color: { argb: "FF0B4A8B" } } };

    const head = sheet.getRow(7);
    head.values = section.head;
    head.height = 22;
    head.eachCell((cell, i) => {
      cell.font = { name: "Calibri", bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = fill("FF0B4A8B");
      cell.alignment = { vertical: "middle", horizontal: i > text ? "right" : "left" };
    });
    section.rows.forEach((r, index) => {
      const row = sheet.getRow(8 + index);
      for (let i = 0; i < width; i++) {
        const value = r.cells[i], cell = row.getCell(i + 1);
        cell.value = i < text ? value ?? "" : value === null || value === undefined ? null : value / 100;
        cell.font = { name: "Calibri", size: 10, bold: r.style !== "" && r.style !== undefined, color: { argb: r.style === "title" ? "FF0B4A8B" : "FF172333" } };
        cell.alignment = { vertical: "top", indent: i === 0 ? r.indent ?? 0 : 0, wrapText: i < text };
        if (i >= text) cell.numFmt = '#,##0;[Red](#,##0);"-"';
        cell.border = r.style === "total" ? { top: thin("FF9AAABD"), bottom: thin("FF9AAABD") } : { bottom: thin("FFE8EDF3") };
        if (r.style === "title") cell.fill = fill("FFEAF2FB");
        if (r.style === "total") cell.fill = fill("FFF3F6FA");
      }
    });
    const end = 8 + section.rows.length + 1;
    sheet.getCell(end, 1).value = `Dicetak ${printedAt()}`;
    sheet.getCell(end, 1).font = { italic: true, size: 9, color: { argb: "FF647488" } };
  }
  save(await book.xlsx.writeBuffer(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `${doc.file}.xlsx`);
}

export async function exportPdf(doc) {
  await load("pdf");
  const columns = Math.max(...doc.sections.map((s) => s.head.length));
  const pdf = new window.jspdf.jsPDF({ orientation: columns <= 3 ? "portrait" : "landscape", unit: "pt", format: columns > 10 ? "a3" : "a4" });
  const image = await logo();
  const pageW = pdf.internal.pageSize.getWidth(), pageH = pdf.internal.pageSize.getHeight(), margin = 32;

  doc.sections.forEach((section, index) => {
    if (index) pdf.addPage();
    const text = section.textColumns ?? 1;
    const header = () => {
      pdf.addImage(image, "PNG", margin, 24, 128, 34, "logo", "FAST");
      pdf.setFont("helvetica", "bold").setFontSize(13).setTextColor(...NAVY).text(COMPANY, pageW - margin, 32, { align: "right" });
      pdf.setFontSize(10.5).setTextColor(23, 35, 51).text(`${doc.report}: ${section.title}`, pageW - margin, 46, { align: "right" });
      pdf.setFont("helvetica", "italic").setFontSize(8.5).setTextColor(100, 116, 136).text(`${doc.period} | Dinyatakan dalam Rupiah`, pageW - margin, 58, { align: "right" });
      pdf.setDrawColor(...NAVY).setLineWidth(1.5).line(margin, 68, pageW - margin, 68);
    };
    const size = section.head.length > 7 ? 7 : 8.5;
    window.autoTable(pdf, {
      head: [section.head],
      body: section.rows.map((r) => section.head.map((_, i) => (i < text ? String(r.cells[i] ?? "") : format(r.cells[i])))),
      // halaman terakhir menyisakan ruang untuk tanda tangan
      margin: { top: 78, left: margin, right: margin, bottom: index === doc.sections.length - 1 ? 150 : 40 },
      theme: "plain",
      styles: { font: "helvetica", fontSize: size, cellPadding: { top: 2.6, bottom: 2.6, left: 3.5, right: 3.5 }, textColor: [23, 35, 51], lineColor: [228, 233, 240], lineWidth: { bottom: 0.5 }, overflow: "linebreak" },
      headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" },
      columnStyles: text === 1 && section.head.length > 4 ? { 0: { cellWidth: section.head.length > 10 ? 200 : 160 } } : {},
      didParseCell: (data) => {
        const i = data.column.index;
        if (i >= text) data.cell.styles.halign = "right";
        if (data.section !== "body") return;
        const row = section.rows[data.row.index];
        if (row.style) data.cell.styles.fontStyle = "bold";
        if (row.style === "title") { data.cell.styles.fillColor = [234, 242, 251]; data.cell.styles.textColor = NAVY; }
        if (row.style === "total") data.cell.styles.fillColor = [243, 246, 250];
        if (i >= text && Math.round(row.cells[i] / 100) < 0) data.cell.styles.textColor = [192, 0, 0];
        if (i === 0 && row.indent) data.cell.styles.cellPadding = { top: 2.6, bottom: 2.6, left: 3.5 + row.indent * 9, right: 3.5 };
      },
      didDrawPage: header
    });
  });

  // Kolom tanda tangan di halaman terakhir
  let y = pdf.lastAutoTable.finalY + 26;
  if (y + 80 > pageH - 30) { pdf.addPage(); y = 60; }
  ["Disusun oleh", "Diperiksa oleh", "Disetujui oleh"].forEach((label, i) => {
    const x = margin + ((pageW - 2 * margin) / 3) * (i + 0.5);
    pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(23, 35, 51).text(label, x, y, { align: "center" });
    pdf.setDrawColor(120, 130, 145).setLineWidth(0.7).line(x - 70, y + 58, x + 70, y + 58);
    pdf.text("Nama dan tanggal", x, y + 70, { align: "center" });
  });

  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    pdf.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(100, 116, 136);
    pdf.text(`Dicetak ${printedAt()}`, margin, pageH - 18);
    pdf.text(`Halaman ${p} dari ${pages}`, pageW - margin, pageH - 18, { align: "right" });
  }
  pdf.save(`${doc.file}.pdf`);
}
