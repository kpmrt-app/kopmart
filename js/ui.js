// Semua teks dipasang lewat textContent sehingga aman dari XSS.
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

let timer;
export function toast(message, isError = false) {
  const box = document.getElementById("toast");
  box.textContent = message;
  box.className = isError ? "error" : "";
  box.hidden = false;
  // Popover menaruh pesan di lapisan teratas sehingga tetap terlihat di atas jendela popup.
  box.popover = "manual";
  if (box.matches(":popover-open")) box.hidePopover?.();
  box.showPopover?.();
  clearTimeout(timer);
  timer = setTimeout(() => (box.hidden = true), 4000);
}

export async function withBusy(button, task) {
  button.disabled = true;
  try { await task(); }
  catch (error) { toast(error.message, true); }
  finally { button.disabled = false; }
}

export const badge = (text, tone = "") => el("span", { className: `badge ${tone}`, textContent: text });
export const badgeCell = (text, tone, note = "") => el("td", {}, badge(text, tone), note ? el("div", { className: "by", textContent: note }) : "");

// Pengganti confirm() dan prompt() bawaan browser. Batal atau Esc menghasilkan null.
function ask({ title, message, input, ok = "Ya, lanjutkan" }) {
  return new Promise((resolve) => {
    const field = input ? el("input", { required: true, autocomplete: "off", ...input }) : null;
    const cancel = el("button", { type: "button", className: "ghost", textContent: "Batal" });
    const submit = el("button", { type: "submit", textContent: ok });
    const form = el("form", {}, el("h2", { textContent: title }),
      field ? el("label", {}, message, field) : el("p", { textContent: message }),
      el("div", { className: "dialog-actions" }, cancel, submit));
    const dialog = el("dialog", { className: "password-dialog" }, form);
    let result = null;
    cancel.addEventListener("click", () => dialog.close());
    form.addEventListener("submit", (event) => { event.preventDefault(); result = field ? field.value : true; dialog.close(); });
    dialog.addEventListener("close", () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
    // Fokus awal pada isian, atau pada Batal agar Enter tidak langsung menyetujui.
    (field ?? cancel).focus();
  });
}
export const askConfirm = (message, title = "Konfirmasi") => ask({ title, message });
export const askText = (message, input = {}, title = "Isi data") => ask({ title, message, input, ok: "Simpan" });

/** Jendela popup di atas halaman. Ditambahkan ke halaman agar ikut hilang saat menu berganti. */
export function modal(parent, onClose) {
  const body = el("div");
  const x = el("button", { type: "button", className: "ghost modal-x", textContent: "×", ariaLabel: "Tutup" });
  const dialog = el("dialog", { className: "password-dialog modal" }, x, body);
  x.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => onClose?.());
  parent.append(dialog);
  return {
    body,
    open(...nodes) { body.replaceChildren(...nodes); if (!dialog.open) dialog.showModal(); },
    close() { if (dialog.open) dialog.close(); }
  };
}

/** Tombol pemilih bagian halaman. pages = [[judul, [elemen]]]. */
export function switcher(pages, onShow) {
  const body = el("div");
  const tabs = el("div", { className: "tabs noprint" });
  const show = (index) => {
    [...tabs.children].forEach((t, i) => (t.className = i === index ? "" : "ghost"));
    body.replaceChildren(...pages[index][1]);
    onShow?.(index);
  };
  pages.forEach(([title], i) => {
    const tab = el("button", { type: "button", textContent: title });
    tab.addEventListener("click", () => show(i));
    tabs.append(tab);
  });
  show(0);
  return { tabs, body, show };
}

/** Pembagian halaman tabel. slice() mengembalikan baris halaman aktif dan memperbarui tombolnya. */
export function pager(redraw) {
  let page = 1, size = 25;
  const node = el("div", { className: "pager noprint" });
  const go = (text, target, pages) => {
    const b = el("button", { type: "button", className: "ghost", textContent: text, disabled: target < 1 || target > pages || target === page });
    b.addEventListener("click", () => { page = target; redraw(); });
    return b;
  };
  return {
    node,
    reset() { page = 1; },
    slice(items) {
      const pages = Math.max(1, Math.ceil(items.length / size));
      page = Math.min(page, pages);
      const from = (page - 1) * size;
      const select = el("select", { ariaLabel: "Jumlah baris per halaman" }, ...[25, 50, 100].map((n) => el("option", { value: n, textContent: `${n} baris` })));
      select.value = size;
      select.addEventListener("change", () => { size = Number(select.value); page = 1; redraw(); });
      node.replaceChildren(el("span", { textContent: items.length ? `${from + 1} sampai ${Math.min(from + size, items.length)} dari ${items.length}` : "Tidak ada data" }),
        select, go("«", 1, pages), go("‹", page - 1, pages), el("b", { textContent: `${page} / ${pages}` }), go("›", page + 1, pages), go("»", pages, pages));
      node.hidden = items.length <= 25;
      return items.slice(from, from + size);
    }
  };
}
