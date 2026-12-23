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
export const badgeCell = (text, tone, note = "") => el("td", {}, badge(text, tone), note ? el("div", { textContent: note }) : "");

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
