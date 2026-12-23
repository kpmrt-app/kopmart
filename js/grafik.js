// Grafik SVG ringan tanpa pustaka. Semua nilai uang dalam sen.
import { el } from "./ui.js";

// Urutan warna tetap; sudah diuji agar terbedakan oleh penyandang buta warna.
export const WARNA = ["#1668b8", "#e08a00", "#2e7d32", "#8e5bc0", "#12a3a3", "#c2414b"];
const ABU = "#9aa7b6";

const svg = (tag, props = {}, ...children) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(props)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};
const rupiah = (cents) => `Rp${Math.round(cents / 100).toLocaleString("id-ID")}`;
/** Angka ringkas untuk sumbu dan label: 1,2 M, 350 jt, 25 rb. */
export function ringkas(cents) {
  const n = cents / 100, a = Math.abs(n);
  const [bagi, unit] = a >= 1e12 ? [1e12, " T"] : a >= 1e9 ? [1e9, " M"] : a >= 1e6 ? [1e6, " jt"] : a >= 1e3 ? [1e3, " rb"] : [1, ""];
  return (n / bagi).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + unit;
}

/** Skala sumbu tegak dengan garis bantu pada angka bulat. */
function skala(values, height, top) {
  const max = Math.max(0, ...values), min = Math.min(0, ...values);
  const raw = (max - min || 1) / 4, pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  const hi = Math.ceil(max / step) * step || step, lo = Math.floor(min / step) * step;
  const y = (v) => top + ((hi - v) / (hi - lo)) * height;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
  return { y, ticks };
}

const legend = (items) => el("div", { className: "legend" }, ...items.map(([name, color, line]) => {
  const key = el("i", { className: line ? "line" : "" });
  key.style.background = color;
  return el("span", {}, key, name);
}));

/**
 * Grafik kolom berkelompok, boleh ditambah garis pada sumbu yang sama.
 * series = [{ name, values }], line = { name, values }. Lebar mengikuti wadah (digulir bila sempit).
 */
export function kolom(labels, series, line) {
  // Lebar dasar mengikuti layar agar tulisan tidak membesar atau mengecil berlebihan.
  const sempit = window.innerWidth < 900;
  const W = sempit ? 480 : 1100, H = sempit ? 260 : 300, L = 54, T = 10, B = 26, plot = H - T - B;
  const all = [...series.flatMap((s) => s.values), ...(line?.values ?? [])];
  const { y, ticks } = skala(all, plot, T);
  const band = (W - L - 8) / Math.max(1, labels.length);
  const width = Math.min(30, (band * 0.72) / series.length - 2);
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": series.map((s) => s.name).join(", ") });
  for (const t of ticks) {
    root.append(svg("line", { x1: L, x2: W - 8, y1: y(t), y2: y(t), class: t ? "gridline" : "axis" }),
      Object.assign(svg("text", { x: L - 8, y: y(t) + 4, "text-anchor": "end" }), { textContent: ringkas(t) }));
  }
  const every = Math.ceil(labels.length / (sempit ? 12 : 31));
  labels.forEach((label, i) => {
    const mid = L + band * i + band / 2;
    series.forEach((s, k) => {
      const v = s.values[i], x = mid + (k - series.length / 2) * (width + 2) + 1;
      const h = Math.abs(y(v) - y(0)), r = Math.min(4, h, width / 2), top = Math.min(y(v), y(0));
      if (!h) return;
      const d = v >= 0
        ? `M${x} ${top + h}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + width - r}Q${x + width} ${top} ${x + width} ${top + r}V${top + h}Z`
        : `M${x} ${top}V${top + h - r}Q${x} ${top + h} ${x + r} ${top + h}H${x + width - r}Q${x + width} ${top + h} ${x + width} ${top + h - r}V${top}Z`;
      root.append(svg("path", { d, fill: s.color ?? WARNA[k], class: "mark", "data-tip": `${s.name} ${label}: ${rupiah(v)}` }));
    });
    if (i % every === 0) root.append(Object.assign(svg("text", { x: mid, y: H - 8, "text-anchor": "middle" }), { textContent: label }));
  });
  if (line) {
    const color = line.color ?? WARNA[2];
    const points = line.values.map((v, i) => [L + band * i + band / 2, y(v)]);
    root.append(svg("polyline", { points: points.join(" "), class: "trend", stroke: color }),
      ...points.map(([x, py], i) => svg("circle", { cx: x, cy: py, r: 4.5, fill: color, class: "point", "data-tip": `${line.name} ${labels[i]}: ${rupiah(line.values[i])}` })));
  }
  const names = [...series.map((s, k) => [s.name, s.color ?? WARNA[k]]), ...(line ? [[line.name, line.color ?? WARNA[2], true]] : [])];
  return el("div", {}, names.length > 1 ? legend(names) : "", el("div", { className: "chart-scroll" }, root));
}

/** Grafik area untuk satu deret, misalnya saldo kas per bulan. */
export function area(labels, values, name, color = WARNA[0]) {
  const W = window.innerWidth < 900 ? 400 : 520, H = 220, L = 54, T = 12, B = 26, plot = H - T - B;
  const { y, ticks } = skala(values, plot, T);
  const step = (W - L - 24) / Math.max(1, labels.length - 1);
  const points = values.map((v, i) => [labels.length > 1 ? L + 8 + step * i : (W + L) / 2, y(v)]);
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": name });
  for (const t of ticks) {
    root.append(svg("line", { x1: L, x2: W - 8, y1: y(t), y2: y(t), class: t ? "gridline" : "axis" }),
      Object.assign(svg("text", { x: L - 8, y: y(t) + 4, "text-anchor": "end" }), { textContent: ringkas(t) }));
  }
  if (points.length) {
    root.append(svg("path", { d: `M${points[0][0]} ${y(0)}L${points.join("L")}L${points.at(-1)[0]} ${y(0)}Z`, fill: color, "fill-opacity": ".13" }),
      svg("polyline", { points: points.join(" "), class: "trend", stroke: color }),
      ...points.map(([x, py], i) => svg("circle", { cx: x, cy: py, r: 4.5, fill: color, class: "point", "data-tip": `${name} ${labels[i]}: ${rupiah(values[i])}` })));
  }
  const every = Math.ceil(labels.length / 12);
  labels.forEach((label, i) => i % every === 0 && root.append(Object.assign(svg("text", { x: points[i][0], y: H - 8, "text-anchor": "middle" }), { textContent: label })));
  return el("div", { className: "chart-scroll" }, root);
}

/** Grafik donat. items = [[nama, nilai]]. Lebih dari enam bagian digabung menjadi "Lainnya". */
export function donat(items, title) {
  let parts = items.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const other = parts.length > 6 ? parts.slice(5).reduce((s, [, v]) => s + v, 0) : 0;
  if (other) parts = [...parts.slice(0, 5), ["Lainnya", other]];
  const total = parts.reduce((s, [, v]) => s + v, 0);
  if (!total) return el("p", { className: "empty", textContent: "Belum ada data." });
  const R = 46, C = 2 * Math.PI * R;
  const root = svg("svg", { viewBox: "0 0 120 120", class: "donut-svg", role: "img", "aria-label": title });
  let start = 0;
  const color = (name, i) => (name === "Lainnya" && other ? ABU : WARNA[i]);
  parts.forEach(([name, v], i) => {
    const length = (v / total) * C, gap = parts.length > 1 ? 1.5 : 0;
    root.append(svg("circle", { cx: 60, cy: 60, r: R, class: "slice", stroke: color(name, i), "stroke-dasharray": `${Math.max(0.5, length - gap)} ${C}`,
      "stroke-dashoffset": -start, transform: "rotate(-90 60 60)", "data-tip": `${name}: ${rupiah(v)}` }));
    start += length;
  });
  root.append(Object.assign(svg("text", { x: 60, y: 58, "text-anchor": "middle", class: "donut-value" }), { textContent: ringkas(total) }),
    Object.assign(svg("text", { x: 60, y: 73, "text-anchor": "middle" }), { textContent: "Total" }));
  return el("div", { className: "donut-box" }, root, el("ul", { className: "donut-legend" }, ...parts.map(([name, v], i) => {
    const key = el("i");
    key.style.background = color(name, i);
    return el("li", {}, key, el("span", { textContent: name }), el("b", { textContent: `${((v / total) * 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%` }), el("small", { textContent: rupiah(v) }));
  })));
}

/** Peringkat batang mendatar. items = [[nama, nilai]], sudah terurut. */
export function batang(items, color = WARNA[0]) {
  if (!items.length) return el("p", { className: "empty", textContent: "Belum ada data." });
  const max = Math.max(1, ...items.map(([, v]) => Math.abs(v)));
  return el("ol", { className: "hbars" }, ...items.map(([name, v]) => {
    const fill = el("i");
    fill.style.width = `${(Math.abs(v) / max) * 100}%`;
    fill.style.background = color;
    return el("li", {}, el("span", { textContent: name }), el("b", { textContent: rupiah(v) }), el("div", {}, fill));
  }));
}

/** Garis mini pada kartu ringkasan. */
export function mini(values, color) {
  const max = Math.max(...values), min = Math.min(...values), span = max - min || 1;
  const points = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * 96 + 2},${26 - ((v - min) / span) * 22}`);
  return svg("svg", { viewBox: "0 0 100 30", class: "spark", preserveAspectRatio: "none", "aria-hidden": "true" },
    svg("polyline", { points: points.join(" "), stroke: color }));
}
