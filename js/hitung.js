// Perhitungan laporan. Semua nilai dalam sen dengan tanda: debit positif, kredit negatif.
export const monthKey = (year, m) => `${year}-${String(m).padStart(2, "0")}`;

export const movement = (balances, year, m, id) => {
  const a = balances[monthKey(year, m)]?.[id];
  return a ? a.d - a.k : 0;
};

/** Saldo sampai akhir bulan m (m = 0 berarti saldo awal tahun). */
export const balanceAt = (opening, balances, year, m, id) => {
  let total = opening[id] ?? 0;
  for (let i = 1; i <= m; i++) total += movement(balances, year, i, id);
  return total;
};

const monthNo = (p) => Number(p.slice(0, 4)) * 12 + Number(p.slice(5, 7)) - 1;

/** Harus sama dengan accumulated_ di Aset.gs. */
export function depreciation(asset, period) {
  const end = asset.stop && asset.stop < period ? asset.stop : period;
  const used = Math.max(0, Math.min(asset.life, monthNo(end) - monthNo(asset.start) + 1));
  const cost = period >= asset.date.slice(0, 7) ? Math.round(asset.cost * 100) : 0;
  const accumulated = cost ? Math.round((cost * used) / asset.life) : 0;
  return { used, cost, accumulated, book: cost - accumulated };
}

const BS = ["Asset", "Liability", "Equity"];

export function computeLK(layout, accounts, opening, balances, year, upto) {
  const months = Array.from({ length: upto }, (_, i) => i + 1);
  const byN = new Map(layout.map((r) => [r.n, r]));
  const mapped = new Set(layout.map((r) => r.acc).filter(Boolean));
  const used = new Set(Object.keys(opening));
  for (const m of months) Object.keys(balances[monthKey(year, m)] ?? {}).forEach((id) => used.add(id));
  const outside = [...used].filter((id) => !mapped.has(id));
  const group = (id) => {
    const type = accounts.get(id)?.type;
    if (!BS.includes(type)) return "pbt";
    return type === "Asset" ? "aktiva" : "pasiva";
  };
  const extra = (key, m) => outside.filter((id) => group(id) === key).reduce((sum, id) => sum +
    (key === "pbt" ? -movement(balances, year, m, id) : (key === "aktiva" ? 1 : -1) * balanceAt(opening, balances, year, m, id)), 0);

  const cache = new Map();
  const pbtRow = layout.find((r) => r.key === "pbt");
  function value(row, m) {
    const key = `${row.n}:${m}`;
    if (cache.has(key)) return cache.get(key);
    const isBS = row.n < 89;
    let result = 0;
    if (row.type === "acc") {
      const net = isBS ? balanceAt(opening, balances, year, m, row.acc) : movement(balances, year, m, row.acc);
      result = row.sign === "K" ? -net : net;
    } else if (row.type === "lr") {
      result = -balanceAt(opening, balances, year, m, row.acc);
      for (let i = 1; i <= m; i++) result += value(pbtRow, i);
    } else if (row.type === "sum") {
      result = row.parts.reduce((sum, p) => sum + p.s * value(byN.get(p.n), m), 0);
      if (row.key) result += extra(row.key, m);
    } else if (row.type === "tax") {
      result = Math.round(value(pbtRow, m) * 0.11);
    } else if (row.type === "net") {
      result = value(pbtRow, m) - Math.round(value(pbtRow, m) * 0.11);
    }
    cache.set(key, result);
    return result;
  }

  const total = layout.find((r) => r.key === "aktiva"), liab = layout.find((r) => r.key === "pasiva");
  const rows = [];
  for (const row of layout) {
    if (row.key) {
      const rest = months.map((m) => extra(row.key, m));
      if (rest.some(Boolean)) rows.push({ n: row.n - 0.5, type: "acc", label: `Akun di luar template (${outside.filter((id) => group(id) === row.key).join(", ")})`, values: rest, ytd: row.n > 89 ? rest.reduce((a, b) => a + b, 0) : null });
    }
    const values = row.type === "title" ? months.map(() => null) : months.map((m) => value(row, m));
    const ytd = row.type === "title" ? null : row.n > 89 ? values.reduce((a, b) => a + b, 0) : values[upto - 1];
    rows.push({ n: row.n, type: row.type, label: row.label, values, ytd });
  }
  return { rows, check: months.map((m) => value(total, m) - value(liab, m)) };
}
