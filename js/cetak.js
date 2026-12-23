// Dokumen cetak unit usaha: nota rekonsiliasi tenant, bukti setoran minimarket, dan rekap pencairan kantin.
// Susunan mengikuti Template_Nota dan Template_Report_QRIS pada aplikasi lama.
import { load, picture } from "./ekspor.js";

const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const INK = [20, 20, 20];
export const tanggal = (iso) => `${Number(iso.slice(8, 10))} ${BULAN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
export const hari = (iso) => HARI[new Date(`${iso}T00:00:00Z`).getUTCDay()];
const rp = (n) => `Rp${Math.round(n || 0).toLocaleString("id-ID")}`;
const num = (n) => Math.round(n || 0).toLocaleString("id-ID");
const checker = (t) => t.checkerName || t.verifiedByName || "";

export function terbilang(value) {
  const dasar = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];
  const eja = (n) => {
    if (n < 12) return dasar[n];
    if (n < 20) return `${eja(n - 10)} belas`;
    if (n < 100) return `${eja(Math.floor(n / 10))} puluh ${eja(n % 10)}`;
    if (n < 200) return `seratus ${eja(n - 100)}`;
    if (n < 1000) return `${eja(Math.floor(n / 100))} ratus ${eja(n % 100)}`;
    if (n < 2000) return `seribu ${eja(n - 1000)}`;
    for (const [size, name] of [[1e12, "triliun"], [1e9, "miliar"], [1e6, "juta"], [1e3, "ribu"]]) {
      if (n >= size) return `${eja(Math.floor(n / size))} ${name} ${eja(n % size)}`;
    }
  };
  const text = (eja(Math.round(value)) || "nol").replace(/\s+/g, " ").trim();
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} rupiah`;
}

function write(pdf, value, x, y, { size = 9, bold = false, align = "left" } = {}) {
  pdf.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size).setTextColor(...INK).text(value, x, y, { align });
}

/** Kolom tanda tangan: judul, ruang, garis, nama. x = titik tengah. */
function signature(pdf, x, y, title, name, width, below = "") {
  write(pdf, title, x, y, { align: "center" });
  pdf.setDrawColor(60).setLineWidth(0.3).line(x - width / 2, y + 22, x + width / 2, y + 22);
  write(pdf, name || "(                              )", x, y + 26.5, { align: "center", bold: Boolean(name) });
  if (below) write(pdf, below, x - width / 2, y + 32);
}

async function newPdf(options) {
  await load("pdf");
  return new window.jspdf.jsPDF({ unit: "mm", ...options });
}

/** Satu halaman A5 untuk setiap transaksi kantin. */
export async function notaKantin(rows) {
  const pdf = await newPdf({ format: "a5" });
  const image = await picture("logo-kopkar.png");
  rows.forEach((t, i) => {
    if (i) pdf.addPage();
    pdf.addImage(image, "PNG", 12, 10, 44, 12.2, "kopkar", "FAST");
    write(pdf, ["FORM PERSETUJUAN", "REKONSILIASI DATA TENANT KANTIN"], 100, 15, { size: 9.5, bold: true, align: "center" });
    write(pdf, "Rekapitulasi nota penjualan makanan/minuman dari :", 12, 31);
    [["Waktu :", `${t.date} ${t.time || ""}`], ["Kantin :", t.location], ["Nama Tenant :", t.tenant + (t.special ? " (Pesanan Khusus)" : "")]]
      .forEach(([label, value], n) => { write(pdf, label, 12, 39 + n * 7); write(pdf, String(value || ""), 40, 39 + n * 7, { bold: true }); });

    const pct = t.sharePct ?? 15, fee = (v) => Math.round((v || 0) * pct) / 100;
    window.autoTable(pdf, {
      startY: 60, margin: { left: 12, right: 12 }, theme: "grid",
      styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: [90, 90, 90], lineWidth: 0.2, halign: "center", cellPadding: 2.2 },
      headStyles: { fillColor: [204, 204, 204], textColor: INK, fontStyle: "bold" },
      columnStyles: { 0: { halign: "left", cellWidth: 46 } },
      head: [["TRANSAKSI", "QRIS", "CASH"]],
      body: [
        ["Jumlah Nota", num(t.notaQris), num(t.notaCash)],
        ["Pendapatan", rp(t.qris), rp(t.cash)],
        ["Total Pendapatan", { content: rp(t.total), colSpan: 2, styles: { fontStyle: "bold" } }],
        [`Bagi Hasil ${pct}%`, rp(fee(t.qris)), rp(fee(t.cash))],
        ["Pengembalian ke Tenant", rp(t.qris - fee(t.qris)), rp(t.cash - fee(t.cash))]
      ]
    });

    let y = pdf.lastAutoTable.finalY + 9;
    write(pdf, "Berdasarkan Rekapitulasi di atas, maka di sepakati :", 12, y);
    const box = (checked, label, at) => {
      pdf.setDrawColor(40).setLineWidth(0.3).rect(12, at - 3, 3.5, 3.5);
      if (checked) pdf.setLineWidth(0.5).line(12.6, at - 1.4, 13.5, at - 0.3).line(13.5, at - 0.3, 15, at - 2.5);
      write(pdf, label, 18, at, { size: 8.5 });
    };
    box(!t.note, "Perincian rekapitulasi di atas sudah sesuai dan disepakati", y + 7);
    box(Boolean(t.note), "Perincian rekapitulasi di atas dengan catatan (jelaskan) :", y + 13);
    if (t.note) write(pdf, pdf.splitTextToSize(t.note, 115), 18, y + 19, { size: 8.5 });

    y += 36;
    write(pdf, `Tangerang, ${tanggal(t.date)}`, 12, y);
    signature(pdf, 37, y + 7, "PIHAK TENANT KANTIN,", t.cashierName, 48);
    signature(pdf, 111, y + 7, "PIHAK KOPKAR GMF,", checker(t), 48);
    write(pdf, "*coret yang tidak perlu", 12, 198, { size: 7.5 });
  });
  pdf.save(rows.length === 1 ? `Nota ${rows[0].tenant} ${rows[0].date} ${rows[0].shift}.pdf` : `Nota Kantin ${rows.length} transaksi.pdf`);
}

/** Satu halaman A5 untuk setiap setoran minimarket. */
export async function buktiMinimarket(rows) {
  const pdf = await newPdf({ format: "a5" });
  const image = await picture("logo-kopkar.png");
  rows.forEach((t, i) => {
    if (i) pdf.addPage();
    pdf.addImage(image, "PNG", 12, 8, 36, 10, "kopkar", "FAST");
    write(pdf, "KOPMART E-JOURNAL", 136, 13, { size: 12, bold: true, align: "right" });
    write(pdf, "BUKTI SETORAN KAS MINIMARKET", 136, 19, { size: 9.5, bold: true, align: "right" });
    const rule = (y) => pdf.setDrawColor(40).setLineWidth(0.4).line(12, y, 136, y);
    const pair = (label, value, y, bold) => { write(pdf, label, 12, y, { bold }); write(pdf, `: ${value}`, 55, y, { bold }); };
    rule(24);
    [["ID Transaksi", t.oldId || t.id], ["Tanggal", tanggal(t.date)], ["Waktu", t.time || "-"], ["Kasir", t.cashierName || "-"],
      ["Checker", checker(t) || "-"], ["Shift", t.shift]].forEach(([label, value], n) => pair(label, value, 32 + n * 6));
    rule(68);
    write(pdf, "Rincian Penerimaan:", 12, 75, { bold: true });
    [["Jumlah Transaksi", `${num(t.count)} transaksi`], ["QRIS", rp(t.qris)], ["CASH", rp(t.cash)], ["EDC", rp(t.edc)], ["Voucher", rp(t.voucher)]]
      .forEach(([label, value], n) => pair(label, value, 82 + n * 6));
    pair("TOTAL PENDAPATAN", rp(t.total), 115, true);
    pair("MARGIN KOTOR", rp(t.margin), 121, true);
    write(pdf, pdf.splitTextToSize(`Keterangan: ${t.note || "-"}`, 124), 12, 130);
    rule(142);
    write(pdf, `Tangerang, ${tanggal(t.date)}`, 12, 150);
    signature(pdf, 37, 157, "Disetor oleh,", t.cashierName, 48);
    signature(pdf, 111, 157, "Diperiksa oleh,", checker(t), 48);
    write(pdf, "Dokumen ini dihasilkan oleh sistem.", 74, 198, { size: 7.5, align: "center" });
  });
  pdf.save(rows.length === 1 ? `Setoran Minimarket ${rows[0].date} ${rows[0].shift}.pdf` : `Setoran Minimarket ${rows.length} transaksi.pdf`);
}

/**
 * Menyusun baris pencairan per tanggal dan tenant.
 * withCash = false: hanya QRIS. true: QRIS dan tunai. Bagi hasil dipotong per transaksi.
 */
export function pencairan(rows, tenants, withCash) {
  const groups = new Map();
  for (const t of rows) {
    const key = `${t.date}|${t.tenantId}|${t.special ? 1 : 0}`;
    const g = groups.get(key) ?? { date: t.date, name: t.tenant + (t.special ? " Special" : ""), location: t.location,
      account: tenants[t.tenantId]?.accountNo || t.accountNo || "", qris: 0, cash: 0, fee: 0 };
    const cash = withCash ? Math.round(t.cash || 0) : 0, qris = Math.round(t.qris || 0), pct = t.sharePct ?? 15;
    g.qris += qris;
    g.cash += cash;
    g.fee += qris + cash - Math.round((qris + cash) * (100 - pct) / 100);
    groups.set(key, g);
  }
  const list = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  list.forEach((g) => (g.pay = g.qris + g.cash - g.fee));
  const total = list.reduce((s, g) => ({ qris: s.qris + g.qris, cash: s.cash + g.cash, fee: s.fee + g.fee, pay: s.pay + g.pay }),
    { qris: 0, cash: 0, fee: 0, pay: 0 });
  const head = ["No", "Nama Kantin", "Kantin", "Hari", "Tanggal", "No. Rekening", "Transaksi QRIS", ...(withCash ? ["Transaksi Tunai"] : []), "Fee 15%", "Bayar Tenant"];
  const body = list.map((g, i) => [i + 1, g.name, g.location, hari(g.date), tanggal(g.date), g.account || "-", g.qris, ...(withCash ? [g.cash] : []), g.fee, g.pay]);
  const totals = [total.qris, ...(withCash ? [total.cash] : []), total.fee, total.pay];
  return { head, body, totals, pay: total.pay, label: withCash ? "Pencairan QRIS dan Tunai" : "Pencairan QRIS" };
}

const JUDUL = "Rekapitulasi Kantin KOPKAR PT.GMF AEROASIA SEJAHTERA";
const TTD = ["Dibuat Oleh,", "Verifikasi Oleh,", "Disetujui Oleh,"];
const fileName = (data, period) => `${data.label} ${period}`.replace(/[^A-Za-z0-9 ._-]+/g, " ");

export async function pencairanPdf(data, period) {
  const pdf = await newPdf({ format: "a4", orientation: "landscape" });
  const image = await picture("logo-kopkar.png");
  const money = (row, from) => row.map((v, i) => (i >= from ? num(v) : String(v)));
  window.autoTable(pdf, {
    head: [data.head], body: data.body.map((r) => money(r, 6)),
    foot: [[{ content: "GRAND TOTAL", colSpan: 6, styles: { halign: "left" } }, ...data.totals.map(num)]],
    showFoot: "lastPage", theme: "grid", margin: { top: 34, left: 10, right: 10, bottom: 14 },
    styles: { font: "helvetica", fontSize: 8, textColor: INK, lineColor: [130, 130, 130], lineWidth: 0.2, cellPadding: 1.6 },
    headStyles: { fillColor: [204, 204, 204], textColor: INK, fontStyle: "bold", halign: "center" },
    footStyles: { fillColor: [235, 235, 235], textColor: INK, fontStyle: "bold", halign: "right" },
    didParseCell: (c) => { if (c.section === "body" && c.column.index >= 6) c.cell.styles.halign = "right"; },
    didDrawPage: () => {
      pdf.addImage(image, "PNG", 10, 8, 40, 11.1, "kopkar", "FAST");
      write(pdf, JUDUL, 287, 15, { size: 12, bold: true, align: "right" });
      write(pdf, `Periode ${period}`, 287, 21, { align: "right" });
    }
  });
  let y = pdf.lastAutoTable.finalY + 9;
  if (y + 68 > 200) { pdf.addPage(); y = 20; }
  write(pdf, `${data.label} : ${rp(data.pay)}`, 10, y, { size: 10, bold: true });
  write(pdf, pdf.splitTextToSize(`Terbilang : ${terbilang(data.pay)}`, 277), 10, y + 7);
  write(pdf, "Mengetahui", 10, y + 20);
  TTD.forEach((label, i) => signature(pdf, 52 + i * 96, y + 27, label, "", 62, "Tanggal :"));
  pdf.save(`${fileName(data, period)}.pdf`);
}

export async function pencairanExcel(data, period) {
  await load("excel");
  const book = new window.ExcelJS.Workbook();
  const width = data.head.length;
  const sheet = book.addWorksheet("Pencairan", { views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" } });
  [6, 34, 16, 10, 18, 24, ...Array(width - 6).fill(16)].forEach((w, i) => (sheet.getColumn(i + 1).width = w));
  const image = book.addImage({ base64: await picture("logo-kopkar.png"), extension: "png" });
  sheet.addImage(image, { tl: { col: 0, row: 0.1 }, ext: { width: 160, height: 44 } });
  const line = { style: "thin", color: { argb: "FF808080" } };
  const put = (row, col, value, font = {}, extra = {}) => {
    const cell = sheet.getCell(row, col);
    Object.assign(cell, { value, font: { name: "Calibri", size: 10, ...font }, ...extra });
    return cell;
  };
  sheet.mergeCells(1, 3, 1, width);
  put(1, 3, JUDUL, { bold: true, size: 13 }, { alignment: { horizontal: "right" } });
  sheet.mergeCells(2, 3, 2, width);
  put(2, 3, `Periode ${period}`, {}, { alignment: { horizontal: "right" } });
  const rows = [data.head, ...data.body, ["GRAND TOTAL", "", "", "", "", "", ...data.totals]];
  rows.forEach((values, r) => values.forEach((value, c) => {
    const bold = r === 0 || r === rows.length - 1;
    const cell = put(4 + r, c + 1, value, { bold }, { border: { top: line, bottom: line, left: line, right: line } });
    if (typeof value === "number" && c >= 6) cell.numFmt = "#,##0";
    if (r === 0) Object.assign(cell, { fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFCCCCCC" } }, alignment: { horizontal: "center" } });
  }));
  let y = 4 + rows.length + 1;
  put(y, 1, `${data.label} :`, { bold: true });
  put(y, width, data.pay, { bold: true }, { numFmt: '"Rp"#,##0' });
  put(y + 1, 1, `Terbilang : ${terbilang(data.pay)}`);
  put(y + 3, 1, "Mengetahui");
  const columns = [2, 5, width - 1];
  TTD.forEach((label, i) => {
    put(y + 4, columns[i], label);
    sheet.getCell(y + 9, columns[i]).border = { bottom: line };
    put(y + 10, columns[i], "Tanggal :");
  });
  const buffer = await book.xlsx.writeBuffer();
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([buffer])), download: `${fileName(data, period)}.xlsx` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
