import { db, doc, onSnapshot } from "./db.js";
import { login, logout, watchAuth } from "./auth.js";
import { el, toast, withBusy } from "./ui.js";
import { openPasswordDialog } from "./sandi.js";
import "./validasi.js";
import { MENU, ROLES } from "./menu.js";
import { renderUsers } from "./modules/pengaturan.js";
import { renderMaster } from "./modules/master.js";
import { renderJournalForm, renderJournalList } from "./modules/jurnal.js";
import { renderLedger, renderTrial, renderLK } from "./modules/laporan.js";
import { renderPeriod } from "./modules/periode.js";
import { renderAssets } from "./modules/aset.js";
import { renderUnit } from "./modules/unit.js";
import { renderDashboard } from "./modules/dashboard.js";
import { renderBills } from "./modules/hutang.js";
import { renderRecon } from "./modules/rekon.js";
import { renderImport } from "./modules/impor.js";

const $ = (id) => document.getElementById(id);
const ICONS = {
  dashboard: "M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z", persetujuan: "M9 12l2 2 4-5M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  "jurnal-input": "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z", "jurnal-daftar": "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  kantin: "M4 3v7a3 3 0 0 0 6 0V3M7 3v18M17 21V3c-2 1-3 4-3 8h3", minimarket: "M3 4h2l2.5 11h11L21 7H6M9 20h.01M18 20h.01",
  "hutang-piutang": "M3 6h18v12H3zM3 10h18M7 15h4", rekonsiliasi: "M4 8h14l-3-3M20 16H6l3 3", aset: "M3 21h18M5 21V5l8-2v18M13 9h6v12M9 8h.01M9 12h.01M9 16h.01",
  "buku-besar": "M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z", "neraca-saldo": "M12 3v18M7 21h10M4 7h16M4 7l-3 6h6zM20 7l-3 6h6z",
  "lk-konsol": "M4 20V4M4 20h16M8 16v-5M12 16V7M16 16v-8", periode: "M5 5h14v16H5zM5 10h14M9 3v4M15 3v4", master: "M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0",
  impor: "M12 3v12M7 10l5 5 5-5M4 21h16",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 0 0 0-6M22 20c0-3-2-5-4-5"
};
const icon = (id) => {
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  Object.entries({ width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })
    .forEach(([key, value]) => svg.setAttribute(key, value));
  path.setAttribute("d", ICONS[id] ?? "");
  svg.append(path);
  return svg;
};
/** Halaman pertama per peran. Dashboard sengaja tidak menjadi halaman awal agar datanya hanya dibaca saat menunya dibuka. */
const AWAL = { superadmin: "jurnal-input", accounting: "jurnal-input", manager: "jurnal-daftar", auditor: "jurnal-daftar", kasir_kantin: "kantin", kasir_minimarket: "minimarket" };
let profile = null;
let stopProfile = () => {};
let stopPage = () => {};

function show(view) {
  $("loading").hidden = view !== "loading";
  $("loginView").hidden = view !== "login";
  $("appView").hidden = view !== "app";
}

function route() {
  if (!profile) return;
  stopPage(); stopPage = () => {};
  const allowed = MENU.filter((m) => m.roles.includes(profile.role));
  const page = allowed.find((m) => "#" + m.id === location.hash) || allowed.find((m) => m.id === AWAL[profile.role]) || allowed[0];
  const menu = $("menu");
  menu.replaceChildren();
  let group = "";
  for (const item of allowed) {
    if (item.group !== group) menu.append(el("h3", { textContent: (group = item.group) }));
    menu.append(el("a", { href: "#" + item.id, className: item === page ? "active" : "" }, icon(item.id), item.title));
  }
  $("pageTitle").textContent = page.title;
  $("content").replaceChildren();
  $("content").scrollTop = 0;
  $("sidebar").classList.remove("open");
  if (page.id === "users") stopPage = renderUsers($("content"), profile);
  else if (page.id === "impor") stopPage = renderImport($("content"));
  else if (page.id === "master") stopPage = renderMaster($("content"));
  else if (page.id === "jurnal-input") stopPage = renderJournalForm($("content"));
  else if (page.id === "jurnal-daftar") stopPage = renderJournalList($("content"), profile, false);
  else if (page.id === "persetujuan") stopPage = renderJournalList($("content"), profile, true);
  else if (page.id === "buku-besar") stopPage = renderLedger($("content"));
  else if (page.id === "neraca-saldo") stopPage = renderTrial($("content"));
  else if (page.id === "lk-konsol") stopPage = renderLK($("content"));
  else if (page.id === "periode") stopPage = renderPeriod($("content"), profile);
  else if (page.id === "aset") stopPage = renderAssets($("content"), profile);
  else if (page.id === "kantin" || page.id === "minimarket") stopPage = renderUnit($("content"), profile, page.id);
  else if (page.id === "dashboard") stopPage = renderDashboard($("content"));
  else if (page.id === "hutang-piutang") stopPage = renderBills($("content"), profile);
  else if (page.id === "rekonsiliasi") stopPage = renderRecon($("content"), profile);
  else $("content").append(el("div", { className: "card", textContent: `Modul ini kita bangun pada Tahap ${page.stage}.` }));
}

watchAuth((user) => {
  stopProfile(); stopPage(); stopPage = () => {};
  profile = null;
  if (!user) {
    // Setelah keluar, alamat kembali ke halaman awal agar pengguna berikutnya mulai dari menu pertama.
    history.replaceState(null, "", new URL("./", location.href).pathname);
    $("content").replaceChildren(); return show("login");
  }
  // Memantau profil: perubahan peran atau penonaktifan langsung berlaku.
  stopProfile = onSnapshot(doc(db, "users", user.uid), (snapshot) => {
    const data = snapshot.data();
    if (!data || !data.active) { toast("Akun tidak aktif atau belum terdaftar.", true); return logout(); }
    profile = { uid: user.uid, ...data };
    $("userInfo").replaceChildren(el("b", { textContent: data.name }), ROLES[data.role]);
    $("avatar").textContent = data.name.trim().slice(0, 1).toUpperCase();
    $("avatar").dataset.tip = `${data.name} (${ROLES[data.role]})`;
    show("app");
    route();
  }, () => { toast("Akses ditolak.", true); logout(); });
});

$("loginForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const { username, password } = event.target.elements;
  withBusy(event.submitter, async () => {
    try { await login(username.value, password.value); event.target.reset(); }
    catch { throw new Error("Username atau kata sandi salah, atau koneksi bermasalah."); }
  });
});
$("logoutBtn").addEventListener("click", logout);
$("passwordBtn").addEventListener("click", openPasswordDialog);
$("menuToggle").addEventListener("click", () => $("sidebar").classList.toggle("open"));
$("backdrop").addEventListener("click", () => $("sidebar").classList.remove("open"));
$("menu").addEventListener("click", (event) => { if (event.target.closest("a")) $("sidebar").classList.remove("open"); });
window.addEventListener("hashchange", route);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
