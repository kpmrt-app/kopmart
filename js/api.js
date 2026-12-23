import { auth } from "./db.js";
import { API_URL } from "./config.js";

// Content-Type text/plain menghindari preflight CORS yang tidak didukung Apps Script.
export async function api(action, data = {}) {
  const idToken = await auth.currentUser.getIdToken();
  const response = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, data, idToken })
  });
  const result = await response.json();
  if (!result.ok) throw new Error(result.message);
  return result.data;
}
