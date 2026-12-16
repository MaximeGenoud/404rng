/* Code partagé : Firebase, connexion, barre du site, petits outils. */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
export * from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDvg4-se9FdPT_4U5wkwHpOVX-oECdFWHU",
  authDomain: "rng-39747.firebaseapp.com",
  projectId: "rng-39747",
  storageBucket: "rng-39747.firebasestorage.app",
  messagingSenderId: "924072747502",
  appId: "1:924072747502:web:ef3d327b830d90be0e2eff"
};
const app = initializeApp(firebaseConfig);
export const fb = { auth: getAuth(app), db: getFirestore(app) };

/* ---------- Constantes ---------- */
export const SITE = location.href.split(/[?#]/)[0].replace(/[^/]*$/, "");
export const PSEUDO = /^[A-Za-z0-9_]{3,16}$/;
export const DISCORD_INV = /^https:\/\/(www\.)?(discord\.gg|discord\.com\/invite)\/[\w-]+\/?$/;
export const HOOK = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+\/?$/;
export const PALIERS = [10, 25, 50, 100, 500, 1000];
export const DEFAULT_GRADES = { 10: "Grinder", 25: "Sweaty", 50: "RNG Hunter", 100: "Skyblock Addict", 500: "No Life", 1000: "RNG God" };
export const DEFAULT_RS = { open: true, discord: "", level: 0, delay: "48 h", closed: "La guilde est pleine pour l'instant. Rejoins le Discord : on rouvre dès qu'une place se libère.", pitch: "", req: "Parler français\nÊtre sympa et respectueux\nJouer régulièrement à SkyBlock\nAvoir l'API SkyBlock activée" };
export const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";

/* ---------- Outils ---------- */
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const head = (u, s = 64) => `https://mc-heads.net/avatar/${encodeURIComponent(u || "MHF_Steve")}/${s}`;
export const sky = p => `https://sky.shiiyu.moe/stats/${encodeURIComponent(p)}`;
export const fmt = n => new Intl.NumberFormat("fr-CH").format(n || 0);
export const ts = x => x?.toDate ? x.toDate() : (x instanceof Date ? x : null);
export function ago(x) { const d = ts(x); if (!d) return "à l'instant"; const s = (Date.now() - d) / 1000; if (s < 60) return "à l'instant"; if (s < 3600) return `il y a ${Math.floor(s / 60)} min`; if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`; if (s < 172800) return "hier"; return d.toLocaleDateString("fr-CH", { day: "numeric", month: "long" }) }
export function palier(ok) { let p = 0; for (const k of PALIERS) if ((ok || 0) >= k) p = k; return p }
export function nameHtml(u) { return `<span class="nm${u.color ? " c-" + esc(u.color) : ""}">${esc(u.pseudo)}</span>` }
export function toast(t, bad) { let el = $("toast"); if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el) } el.textContent = t; el.classList.toggle("bad", !!bad); el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, 3200) }
export async function copy(text) { try { await navigator.clipboard.writeText(text); toast("Copié !") } catch (e) { toast("Sélectionne le texte et copie-le à la main", true) } }
export function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)) } catch (e) { return null } }
export function confetti() { if (matchMedia("(prefers-reduced-motion: reduce)").matches) return; const c = ["#ffd23f", "#55ff55", "#c95cff", "#5599ff", "#ff5555", "#55ffff"]; for (let i = 0; i < 70; i++) { const s = document.createElement("i"); s.className = "confetti"; s.style.left = Math.random() * 100 + "vw"; s.style.background = c[i % c.length]; s.style.animationDuration = 2 + Math.random() * 2.5 + "s"; s.style.animationDelay = Math.random() * .6 + "s"; document.body.appendChild(s); setTimeout(() => s.remove(), 5500) } }
document.addEventListener("click", e => { const b = e.target.closest("[data-copy]"); if (b) copy($(b.dataset.copy)?.value ?? b.dataset.copy); if (e.target.closest("[data-login]")) login() });

/* Invitation : ?ref=Pseudo est gardé sur l'appareil, pour toutes les pages */
export function refPseudo() { const q = new URLSearchParams(location.search).get("ref"); if (q && PSEUDO.test(q)) { store("rng.ref", q); return q } const s = store("rng.ref"); return s && PSEUDO.test(s) ? s : null }
export async function loadMember(pseudo) { if (!pseudo) return null; try { const ps = await getDoc(doc(fb.db, "pseudos", pseudo.toLowerCase())); if (!ps.exists()) return null; const uid = ps.data().uid; const u = await getDoc(doc(fb.db, "users", uid)); return u.exists() ? { uid, ...u.data() } : null } catch (e) { console.error(e); return null } }

/* Annonce Discord (webhook lu par les officiers uniquement) */
export async function announce(webhook, embed, name = "404 RNG not found") {
  if (!HOOK.test(webhook || "")) return false;
  try { const r = await fetch(webhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: name, avatar_url: SITE + "logo.png", embeds: [{ timestamp: new Date().toISOString(), ...embed }] }) }); return r.ok } catch (e) { console.error(e); return false }
}

/* ---------- Connexion ---------- */
export async function login() { const prov = new GoogleAuthProvider(); try { await signInWithPopup(fb.auth, prov) } catch (e) { if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(e.code)) signInWithRedirect(fb.auth, prov); else if (e.code !== "auth/popup-closed-by-user") toast("Connexion impossible", true) } }
export const logout = () => signOut(fb.auth);
export const session = { me: null, user: null, isOfficer: false, ready: false };
const listeners = [];
export function onSession(cb) { listeners.push(cb); if (session.ready) cb(session) }
onAuthStateChanged(fb.auth, async u => {
  session.me = u; session.user = null; session.isOfficer = false;
  if (u) {
    try { const d = await getDoc(doc(fb.db, "users", u.uid)); if (d.exists()) session.user = { id: u.uid, ...d.data() } } catch (e) { }
    try { session.isOfficer = (await getDoc(doc(fb.db, "officers", u.uid))).exists() } catch (e) { }
  }
  session.ready = true; renderAccount(); listeners.forEach(cb => cb(session));
});

/* ---------- Barre du site ---------- */
const LINKS = [
  ["index.html", "🏠", "Accueil"],
  ["rejoindre.html", "⛏️", "Postuler"],
  ["defis.html", "🏆", "Défis"],
  ["membres.html", "🧰", "Outils"],
  ["staff.html", "⚙️", "Staff", true],
];
export function mountSite(active) {
  const bar = document.createElement("header"); bar.className = "site";
  bar.innerHTML = `<div class="wrap"><a class="logo" href="index.html"><img src="logo.png" alt=""><b>404 RNG not found</b></a><nav aria-label="Pages du site">${LINKS.map(([h, i, l, staff]) => `<a href="${h}"${h === active ? ' aria-current="page"' : ""}${staff ? ' data-staff hidden' : ""}><span class="ni" aria-hidden="true">${i}</span><span>${l}</span>${staff ? '<span class="count" id="c-todo" hidden></span>' : ""}</a>`).join("")}</nav><div class="acct"><button class="chip" type="button" id="acct-login">👤 Connexion</button><button class="chip" type="button" id="acct-me" hidden title="Se déconnecter"><img id="acct-head" alt=""><span id="acct-name"></span></button></div></div>`;
  document.body.prepend(bar);
  $("acct-login").onclick = login;
  $("acct-me").onclick = () => { if (confirm("Se déconnecter ?")) logout() };
  renderAccount();
}
function renderAccount() {
  if (!$("acct-login")) return;
  const { me, user, isOfficer } = session;
  $("acct-login").hidden = !!me; $("acct-me").hidden = !me;
  if (me) { $("acct-name").textContent = user?.pseudo || me.displayName || "Connecté"; $("acct-head").hidden = !user; $("acct-head").src = user ? head(user.uuid || user.pseudo, 20) : BLANK }
  document.querySelectorAll("[data-staff]").forEach(a => a.hidden = !isOfficer);
}
export function setTodoCount(n) { const c = $("c-todo"); if (c) { c.hidden = !n; c.textContent = n } }
