import { signInWithEmailAndPassword, signOut, onAuthStateChanged, setPersistence, browserSessionPersistence }
  from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { auth } from "./db.js";
import { EMAIL_DOMAIN } from "./config.js";

export async function login(username, password) {
  await setPersistence(auth, browserSessionPersistence);
  const email = `${username.trim().toLowerCase()}@${EMAIL_DOMAIN}`;
  return signInWithEmailAndPassword(auth, email, password);
}
export const logout = () => signOut(auth);
export const watchAuth = (callback) => onAuthStateChanged(auth, callback);
