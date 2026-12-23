const SEMUA = ["superadmin", "manager", "accounting", "auditor"];
const KELOLA = ["superadmin", "manager", "accounting"];

export const ROLES = {
  superadmin: "Super Admin",
  manager: "Finance Manager",
  accounting: "Accounting",
  kasir_kantin: "Petugas Kantin",
  kasir_minimarket: "Kasir Minimarket",
  auditor: "Auditor"
};

// [id, judul, kelompok, peran, tahap]
export const MENU = [
  ["dashboard", "Dashboard", "Beranda", SEMUA, 7],
  ["persetujuan", "Menunggu Persetujuan", "Beranda", ["superadmin", "manager"], 3],
  ["jurnal-input", "Input Jurnal", "Jurnal", ["superadmin", "accounting"], 3],
  ["jurnal-daftar", "Daftar Jurnal", "Jurnal", SEMUA, 3],
  ["kantin", "Kas Kantin", "Unit Usaha", [...SEMUA, "kasir_kantin"], 6],
  ["minimarket", "Minimarket", "Unit Usaha", [...SEMUA, "kasir_minimarket"], 6],
  ["hutang-piutang", "Hutang Piutang", "Keuangan", SEMUA, 7],
  ["rekonsiliasi", "Rekonsiliasi Bank", "Keuangan", SEMUA, 7],
  ["aset", "Aset Tetap", "Aset", SEMUA, 5],
  ["buku-besar", "Buku Besar", "Laporan", SEMUA, 4],
  ["neraca-saldo", "Neraca Saldo", "Laporan", SEMUA, 4],
  ["lk-konsol", "LK Konsol", "Laporan", SEMUA, 4],
  ["periode", "Saldo Awal dan Periode", "Tutup Periode", KELOLA, 4],
  ["master", "COA, Bank, Tenant", "Pengaturan", KELOLA, 2],
  ["impor", "Impor Excel", "Pengaturan", ["superadmin"], 8],
  ["users", "Pengguna", "Pengaturan", ["superadmin"], 1]
].map(([id, title, group, roles, stage]) => ({ id, title, group, roles, stage }));
