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
