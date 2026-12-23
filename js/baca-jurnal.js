// Mengubah baris sheet "Laporan Jurnal" menjadi jurnal seimbang. Tanpa DOM agar dapat diuji.
const TOLERANCE = 100; // sen; selisih pembulatan sampai Rp1 disesuaikan otomatis

const isoDate = (serial) => new Date(Math.round((serial - 25569) * 864e5)).toISOString().slice(0, 10);
const clean = (v) => String(v ?? "").trim();
const balance = (rows) => rows.reduce((s, r) => s + r.debit - r.credit, 0);

/** rows: larik baris sheet (nilai mentah). from dan to berbentuk "YYYY-MM". Nilai uang dalam sen. */
export function readJournals(rows, from, to) {
  const errors = [], warnings = [];
  const headerAt = rows.findIndex((r) => r.some((c) => clean(c).toLowerCase() === "tgl jurnal"));
  if (headerAt < 0) return { journals: [], errors: ['Kolom "Tgl Jurnal" tidak ditemukan.'], warnings, rounding: 0 };
  const names = rows[headerAt].map((c) => clean(c).toLowerCase());
  const col = Object.fromEntries(Object.entries({ date: "tgl jurnal", ref: "no ref", code: "coa", account: "account", debit: "debit", credit: "kredit", memo: "keterangan", month: "bln" })
    .map(([key, title]) => [key, names.indexOf(title)]));
  const missing = ["code", "debit", "credit", "memo"].filter((k) => col[k] < 0);
  if (missing.length) return { journals: [], errors: ["Kolom COA, DEBIT, KREDIT, atau Keterangan tidak ditemukan."], warnings, rounding: 0 };

  const days = new Map();
  const outside = [];
  const MONTHS = ["jan", "feb", "mar", "apr", "mei", "jun", "jul", "agu", "sep", "okt", "nov", "des"];
  rows.slice(headerAt + 1).forEach((r, i) => {
    const line = headerAt + i + 2;
    const rawDebit = r[col.debit], rawCredit = r[col.credit];
    const badNumber = [rawDebit, rawCredit].some((v) => typeof v !== "number" && !["", "-"].includes(clean(v)));
    const cents = (v) => (typeof v === "number" ? Math.round(v * 100) : 0);
    let debit = cents(rawDebit), credit = cents(rawCredit);
    if (debit < 0) { credit -= debit; debit = 0; }
    if (credit < 0) { debit -= credit; credit = 0; }
    const serial = r[col.date];
    if (typeof serial !== "number") {
      // Baris saldo awal tidak bertanggal dan memang dilewati; tanggal berupa teks harus diperbaiki.
      if (clean(serial) && (debit || credit)) errors.push(`Baris ${line}: tanggal "${clean(serial)}" bukan format tanggal Excel.`);
      return;
    }
    const date = isoDate(serial);
    if (date.slice(0, 7) < from || date.slice(0, 7) > to) {
      // Label bulan masuk rentang tetapi tanggalnya tidak: beri tahu, jangan diam-diam dilewati.
      const m = MONTHS.indexOf(clean(r[col.month]).toLowerCase().slice(0, 3).replace("may", "mei").replace("aug", "agu").replace("oct", "okt").replace("dec", "des"));
      const labelled = `${from.slice(0, 4)}-${String(m + 1).padStart(2, "0")}`;
      if (m >= 0 && date.slice(0, 4) === from.slice(0, 4) && labelled >= from && labelled <= to && (debit || credit)) outside.push(line);
      return;
    }
    if (badNumber) return void errors.push(`Baris ${line}: DEBIT atau KREDIT bukan angka.`);
    if (!debit && !credit) return;
    if (debit && credit) return void errors.push(`Baris ${line}: debit dan kredit terisi bersamaan.`);
    // Baris tanpa kode dikenali dari nama akunnya dan dipasangkan di layar.
    const account = col.account < 0 ? "" : clean(r[col.account]);
    const code = clean(r[col.code]).replace(/^0$/, "") || (account && `tanpa kode: ${account}`);
    if (!code) return void errors.push(`Baris ${line}: kode COA dan nama akun kosong.`);
    if (!days.has(date)) days.set(date, []);
    days.get(date).push({ line, date, src: code, account, memo: clean(r[col.memo]), ref: col.ref < 0 ? "" : clean(r[col.ref]).replace(/^0$/, ""), debit, credit });
  });

  if (outside.length) warnings.push(`Baris ${outside.join(", ")}: kolom Bln masuk rentang, tetapi tanggalnya di luar rentang. Baris ini tidak diimpor.`);
  const groups = [];
  let leftovers = [];
  for (const date of [...days.keys()].sort()) {
    let current = [];
    for (const row of days.get(date)) {
      current.push(row);
      if (current.length > 1 && Math.abs(balance(current)) <= TOLERANCE) { groups.push(current); current = []; }
    }
    if (current.length) leftovers.push(current);
  }
  // Pasangan debit dan kredit yang berbeda tanggal dalam satu bulan digabung.
  while (leftovers.length) {
    const first = leftovers.shift();
    const j = leftovers.findIndex((g) => g[0].date.slice(0, 7) === first[0].date.slice(0, 7) && Math.abs(balance([...first, ...g])) <= TOLERANCE);
    if (j < 0) {
      errors.push(`Tanggal ${first[0].date}, baris ${first.map((r) => r.line).join(", ")}: tidak seimbang, selisih Rp${(balance(first) / 100).toLocaleString("id-ID")}.`);
      continue;
    }
    const [second] = leftovers.splice(j, 1);
    warnings.push(`Baris ${[...first, ...second].map((r) => r.line).join(", ")}: tanggal berbeda (${first[0].date} dan ${second[0].date}), dipakai ${second[0].date}.`);
    groups.push([...first, ...second]);
  }

  let rounding = 0;
  const seen = new Map();
  const journals = groups.map((g) => {
    const diff = balance(g);
    if (diff) {
      const side = diff > 0 ? "credit" : "debit";
      [...g].reverse().find((r) => r[side])[side] += Math.abs(diff);
      rounding += Math.abs(diff);
    }
    const date = g.map((r) => r.date).sort().at(-1);
    const journal = { date, ref: g[0].ref, description: (g[0].memo || "Impor Excel").slice(0, 120), lines: g };
    // Jurnal yang isinya persis sama diberi nomor urut agar tetap dihitung dan tetap dikenali saat diunggah ulang.
    const key = JSON.stringify([date, journal.ref, journal.description, g.map((r) => [r.src, r.debit, r.credit])]);
    journal.n = seen.get(key) ?? 0;
    seen.set(key, journal.n + 1);
    return journal;
  }).sort((a, b) => a.date.localeCompare(b.date));
  return { journals, errors, warnings, rounding };
}
