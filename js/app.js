import { db, doc, onSnapshot } from "./db.js";
import { login, logout, watchAuth } from "./auth.js";
import { el, toast, withBusy } from "./ui.js";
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

const $ = (id) => document.getElementById(id);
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
  const page = allowed.find((m) => "#" + m.id === location.hash) || allowed[0];
  const menu = $("menu");
  menu.replaceChildren();
  let group = "";
  for (const item of allowed) {
    if (item.group !== group) menu.append(el("h3", { textContent: (group = item.group) }));
    menu.append(el("a", { href: "#" + item.id, textContent: item.title, className: item === page ? "active" : "" }));
  }
  $("pageTitle").textContent = page.title;
  $("content").replaceChildren();
  $("sidebar").classList.remove("open");
  if (page.id === "users") stopPage = renderUsers($("content"), profile);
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
  if (!user) { $("content").replaceChildren(); return show("login"); }
  // Memantau profil: perubahan peran atau penonaktifan langsung berlaku.
  stopProfile = onSnapshot(doc(db, "users", user.uid), (snapshot) => {
    const data = snapshot.data();
    if (!data || !data.active) { toast("Akun tidak aktif atau belum terdaftar.", true); return logout(); }
    profile = { uid: user.uid, ...data };
    $("userInfo").textContent = `${data.name} (${ROLES[data.role]})`;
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
$("menuToggle").addEventListener("click", () => $("sidebar").classList.toggle("open"));
window.addEventListener("hashchange", route);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
