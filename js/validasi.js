// Mengganti gelembung validasi dan tooltip bawaan browser dengan tampilan aplikasi.
function message(field) {
  const v = field.validity;
  if (v.valueMissing) return field.tagName === "SELECT" || field.type === "file" ? "Pilih salah satu lebih dahulu." : "Wajib diisi.";
  if (v.badInput) return field.type === "number" ? "Isi dengan angka yang benar." : "Isian belum lengkap.";
  if (v.tooShort) return `Minimal ${field.minLength} karakter.`;
  if (v.patternMismatch) return field.dataset.hint || "Format tidak sesuai.";
  if (v.rangeUnderflow) return `Nilai paling kecil ${field.min}.`;
  if (v.rangeOverflow) return `Nilai paling besar ${field.max}.`;
  if (v.stepMismatch) return "Angka desimal tidak sesuai ketentuan isian ini.";
  if (v.typeMismatch) return "Format tidak sesuai.";
  return field.validationMessage;
}

const clear = (field) => {
  if (field.nextElementSibling?.className === "field-error") field.nextElementSibling.remove();
  field.removeAttribute("aria-invalid");
};

let focused = false;
// Peristiwa "invalid" tidak merambat, sehingga ditangkap pada fase capture.
document.addEventListener("invalid", (event) => {
  event.preventDefault(); // menahan gelembung browser; formulir tetap tidak terkirim
  const field = event.target;
  clear(field);
  field.setAttribute("aria-invalid", "true");
  field.after(Object.assign(document.createElement("small"), { className: "field-error", role: "alert", textContent: message(field) }));
  if (!focused) {
    focused = true;
    field.focus();
    setTimeout(() => (focused = false));
  }
}, true);
for (const type of ["input", "change"]) document.addEventListener(type, (event) => clear(event.target), true);
document.addEventListener("reset", (event) => [...event.target.elements].forEach(clear), true);

// Keterangan saat disorot: elemen cukup diberi atribut data-tip.
const tip = Object.assign(document.createElement("div"), { id: "tip", hidden: true });
document.body.append(tip);
document.addEventListener("mouseover", (event) => {
  const target = event.target.closest?.("[data-tip]");
  tip.hidden = !target;
  if (!target) return;
  tip.textContent = target.dataset.tip;
  const box = target.getBoundingClientRect();
  const left = Math.max(8, Math.min(box.left + box.width / 2 - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 8));
  const below = box.bottom + 8 + tip.offsetHeight < innerHeight;
  tip.style.left = `${left}px`;
  tip.style.top = `${below ? box.bottom + 8 : box.top - tip.offsetHeight - 8}px`;
});
document.addEventListener("scroll", () => (tip.hidden = true), true);
