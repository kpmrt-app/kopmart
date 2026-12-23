// Isian angka berformat Indonesia: 100.000,00. Properti .value tetap berisi angka biasa ("100000"),
// sehingga kode yang membaca atau mengisi nilai tidak perlu berubah.
const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");

/** Menyisipkan titik ribuan pada ketikan pengguna. */
function rapikan(text, decimals, negative) {
  const minus = negative && text.trim().startsWith("-") ? "-" : "";
  const [whole, ...rest] = text.replace(/[^\d,]/g, "").split(",");
  let bulat = whole.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const koma = decimals && rest.length ? "," + rest.join("").slice(0, decimals) : "";
  if (koma && !bulat) bulat = "0";
  return minus + bulat + koma;
}

/** decimals 2 untuk rupiah, 0 untuk jumlah. negative mengizinkan tanda minus. */
export function inputAngka({ value = "", decimals = 2, negative = false, ...props } = {}) {
  const input = Object.assign(document.createElement("input"), { type: "text", autocomplete: "off",
    inputMode: negative ? "text" : decimals ? "decimal" : "numeric", placeholder: decimals ? "0,00" : "0", ...props });
  const tampil = (n) => n.toLocaleString("id-ID", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

  Object.defineProperty(input, "value", {
    get: () => native.get.call(input).replace(/\./g, "").replace(",", ".").replace(/^-$/, "").replace(/\.$/, ""),
    set: (v) => native.set.call(input, v === "" || v === null || v === undefined || !isFinite(Number(v)) ? "" : tampil(Number(v)))
  });

  input.addEventListener("input", () => {
    const text = native.get.call(input);
    const caret = input.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/[^\d,-]/g, "").length;
    const next = rapikan(text, decimals, negative);
    native.set.call(input, next);
    // Kursor dikembalikan ke posisi setelah angka yang sama.
    let position = 0, seen = 0;
    while (position < next.length && seen < before) if (/[\d,-]/.test(next[position++])) seen++;
    if (document.activeElement === input) input.setSelectionRange(position, position);
  });
  // Tempelan bergaya Inggris (1500.50) diubah ke koma agar nilainya tidak membengkak.
  input.addEventListener("paste", (event) => {
    const pasted = event.clipboardData.getData("text").trim();
    if (!/^-?\d+\.\d{1,2}$/.test(pasted)) return;
    event.preventDefault();
    input.value = pasted;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.addEventListener("focus", () => native.set.call(input, native.get.call(input).replace(/,0*$/, "")));
  input.addEventListener("blur", () => { input.value = input.value; });

  input.value = value;
  return input;
}
