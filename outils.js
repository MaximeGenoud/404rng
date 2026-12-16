/* Page Outils de la guilde 404 RNG not found.
   Sources publiques sans clé : API Hypixel (Bazar, maire, objets, Fire Sales, Bingo), Coflnet (historiques, enchères, flips),
   jacobs.strassburger.dev (concours de Jacob), dépôt NotEnoughUpdates (recettes). */
import { fb, $, esc, head, fmt, ts, ago, toast, copy, session, onSession, mountSite, nameHtml, palier, DEFAULT_GRADES, SITE, PSEUDO, doc, getDoc, collection, query, where, limit, orderBy, onSnapshot, setDoc, updateDoc, deleteDoc, deleteField, Timestamp, serverTimestamp } from "./commun.js";
mountSite("membres.html");

/* =====================================================================
   OUTILS DE BASE
   ===================================================================== */
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)) } catch (e) { return null } };
const isoT = s => Date.parse(/Z$|[+-]\d\d:\d\d$/.test(s) ? s : s + "Z");
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(r.status); return r.json() }
const memo = new Map();
function cached(url, ttl = 120000) { const m = memo.get(url); if (m && Date.now() - m.at < ttl) return m.p; const p = getJSON(url).catch(e => { memo.delete(url); throw e }); memo.set(url, { at: Date.now(), p }); return p }
const coins = n => { n = +n || 0; const a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(2).replace(".", ",") + " B" : a >= 1e6 ? (n / 1e6).toFixed(2).replace(".", ",") + " M" : a >= 1e3 ? (n / 1e3).toFixed(1).replace(".", ",") + " k" : n.toFixed(1).replace(".", ",") };
function parseCoins(s) { s = String(s || "").trim().toLowerCase().replace(/\s/g, "").replace(",", "."); const m = s.match(/^(\d+(?:\.\d+)?)([kmb]?)$/); if (!m) return NaN; return +m[1] * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1) }
function dur(ms) { ms = Math.max(0, ms); const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4), s = Math.floor(ms % 6e4 / 1e3); if (d) return `${d} j ${h} h`; if (h) return `${h} h ${String(m).padStart(2, "0")} min`; return `${m} min ${String(s).padStart(2, "0")} s` }
const realDate = t => new Date(t).toLocaleString("fr-CH", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const clean = s => String(s || "").replace(/§./g, "");
const pretty = id => String(id).replace(/^ENCHANTMENT_(.+)_(\d+)$/, (m, a, b) => a + " " + b).split("_").map(w => w.charAt(0) + w.slice(1).toLowerCase()).join(" ");

/* ---------- Taxes (réglables) ---------- */
let TAX = +(store("rng.tax") || 1.25);
const bzNet = p => p * (1 - TAX / 100);
function ahFees(p) { const list = p < 10e6 ? .01 : p < 100e6 ? .02 : .025, claim = p > 1e6 ? .01 : 0; return { listRate: list, claimRate: claim, list: p * list, claim: p * claim, net: p * (1 - list - claim) } }

/* ---------- Liste officielle des objets (vrais noms), gardée 7 jours ---------- */
let ITEMS = null, itemsP = null;
const TIER_COL = { COMMON: "#132341", UNCOMMON: "#1f9a2e", RARE: "#2f6fd6", EPIC: "#8b34c4", LEGENDARY: "#d07a00", MYTHIC: "#c0189a", DIVINE: "#0f9fb3", SPECIAL: "#d23b3b", VERY_SPECIAL: "#d23b3b" };
function loadItems() {
  if (itemsP) return itemsP;
  itemsP = (async () => {
    const c = store("rng.items"); if (c && Date.now() - c.at < 7 * 864e5 && c.list?.length) { ITEMS = new Map(c.list.map(([i, n, t]) => [i, { n, t }])); return ITEMS }
    try { const j = await getJSON("https://api.hypixel.net/v2/resources/skyblock/items"); const list = (j.items || []).map(i => [i.id, clean(i.name), i.tier || "COMMON"]); ITEMS = new Map(list.map(([i, n, t]) => [i, { n, t }])); store("rng.items", { at: Date.now(), list }) }
    catch (e) { console.error(e); ITEMS = new Map() }
    return ITEMS;
  })();
  return itemsP;
}
const itemName = id => ITEMS?.get(id)?.n || pretty(id);
const itemCol = id => TIER_COL[ITEMS?.get(id)?.t] || "#132341";

/* ---------- Bazar partagé (Bazar, flips, craft, courses, alertes, calculettes) ---------- */
let BZ = new Map(), bzAt = 0, bzP = null;
function loadBZ(force) {
  if (!force && bzP && Date.now() - bzAt < 60000) return bzP;
  bzP = (async () => {
    const [j] = await Promise.all([getJSON("https://api.hypixel.net/v2/skyblock/bazaar"), loadItems()]);
    if (!j.success) throw new Error("bazar");
    BZ = new Map(Object.values(j.products).map(p => { const q = p.quick_status; return [p.product_id, { id: p.product_id, buy: q.buyPrice, sell: q.sellPrice, vol: Math.min(q.buyMovingWeek, q.sellMovingWeek) }] }));
    bzAt = j.lastUpdated || Date.now(); return BZ;
  })().catch(e => { bzP = null; throw e });
  return bzP;
}
/* Prix d'un objet n'importe où : Bazar d'abord, sinon Lowest BIN */
async function lowestBin(id, fresh) { const url = `https://sky.coflnet.com/api/auctions/tag/${encodeURIComponent(id)}/active/bin`; const a = fresh ? await getJSON(url) : await cached(url); const b = (Array.isArray(a) ? a : []).filter(x => x.bin !== false).sort((x, y) => x.startingBid - y.startingBid); return b[0] ? b[0].startingBid / (b[0].count || 1) : null }

/* ---------- Recherche d'objets avec suggestions ---------- */
function itemSearch(input, box, onPick, { bazaarOnly } = {}) {
  Promise.all([loadItems(), bazaarOnly ? loadBZ().catch(() => null) : null]).then(() => { input.disabled = false; input.placeholder = "🔎 Chercher un objet (ex. " + (bazaarOnly ? "Enchanted Diamond" : "Hyperion") + ")" });
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase(); if (q.length < 2) { box.hidden = true; return }
    const pool = bazaarOnly ? [...BZ.keys()].map(id => [id, itemName(id)]) : [...new Set([...(ITEMS?.keys() || []), ...BZ.keys()])].map(id => [id, itemName(id)]);
    const res = pool.filter(([id, n]) => n.toLowerCase().includes(q) || id.toLowerCase().includes(q)).sort((a, b) => a[1].length - b[1].length).slice(0, 12);
    box.innerHTML = res.length ? res.map(([id, n]) => `<button type="button" data-pick="${esc(id)}"><b style="color:${itemCol(id)}">${esc(n)}</b><small>${BZ.has(id) ? "Bazar" : "Enchères"}</small></button>`).join("") : `<p class="muted" style="margin:8px">Aucun objet trouvé.</p>`; box.hidden = false;
  });
  input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); box.querySelector("[data-pick]")?.click() } });
  box.addEventListener("click", e => { const b = e.target.closest("[data-pick]"); if (!b) return; box.hidden = true; input.value = ""; onPick(b.dataset.pick) });
  document.addEventListener("click", e => { if (!e.target.closest(".search")) box.hidden = true });
}

/* ---------- Notifications et rappels (tant que le site est ouvert) ---------- */
let swReg = null;
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").then(r => swReg = r).catch(() => { });
async function askNotif() { if (!("Notification" in window)) { toast("Ton navigateur ne gère pas les notifications", true); return false } if (Notification.permission === "granted") return true; if (Notification.permission === "denied") { toast("Notifications bloquées dans les réglages du navigateur", true); return false } return (await Notification.requestPermission()) === "granted" }
function notify(title, body, tag) { toast(`🔔 ${title}`); if (!("Notification" in window) || Notification.permission !== "granted") return; const o = { body, icon: "icon-192.png", badge: "icon-192.png", tag }; if (swReg) swReg.showNotification(title, o).catch(() => { }); else try { new Notification(title, o) } catch (e) { } }
let REM = store("rng.rem") || {}; // clé -> {t, title, body, lead}
const saveRem = () => store("rng.rem", REM);
async function toggleRem(key, t, title, body, lead = 5) { if (REM[key]) { delete REM[key]; saveRem(); toast("Rappel retiré"); return false } if (!await askNotif()) toast("Rappel ajouté : il s'affichera seulement dans le site"); REM[key] = { t, title, body, lead }; saveRem(); toast(`Rappel ${lead} min avant`); return true }
function tickRem() {
  const now = Date.now(); let ch = false;
  for (const [k, r] of Object.entries(REM)) { if (now >= r.t - r.lead * 60000) { if (now < r.t + 10 * 60000) notify(r.title, r.body, k); delete REM[k]; ch = true } }
  if (ch) saveRem();
  // culture suivie aux concours de Jacob
  if (store("rng.cropNotif") && jacobCrop) { const c = jacob.find(x => x.t > now && x.t - now <= 5 * 60000 && x.crops.includes(jacobCrop)); if (c && store("rng.cropLast") !== c.t) { store("rng.cropLast", c.t); notify(`Jacob's Contest dans 5 min`, `${c.crops.join(" · ")} (ta culture : ${jacobCrop})`, "jacob") } }
}
setInterval(tickRem, 20000);

/* ---------- Graphique pixel (survol, zone min/max, volume) ---------- */
function makeChart(canvas, tip, { lines, band, vol, fmtX, fmtY = coins }) {
  let S = null, geo = null;
  function setup() { const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, w = Math.max(300, r.width), h = 300; canvas.width = w * dpr; canvas.height = h * dpr; const x = canvas.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); return { x, w, h } }
  function msg(t) { S = null; tip.hidden = true; const { x, w, h } = setup(); x.fillStyle = "#0f1b33"; x.fillRect(0, 0, w, h); x.fillStyle = "#9fb0d0"; x.font = '600 16px "Barlow",sans-serif'; x.textAlign = "center"; x.fillText(t, w / 2, h / 2); x.textAlign = "left" }
  function draw(hover) {
    if (!S) return; const { x, w, h } = setup();
    const L = 64, R = 12, T = 14, B = 28, pw = w - L - R, ph = h - T - B, vh = vol ? 50 : 0;
    const keys = [...lines.map(l => l.k), ...(band || [])]; const vals = S.flatMap(p => keys.map(k => p[k])).filter(v => v > 0);
    let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * .08 || hi * .02 || 1; lo = Math.max(0, lo - pad); hi += pad;
    const t0 = S[0].t, t1 = S[S.length - 1].t; const X = t => L + (t - t0) / (t1 - t0 || 1) * pw, Y = v => T + (1 - (v - lo) / (hi - lo)) * (ph - vh); geo = { X, t0, t1, L, pw };
    x.fillStyle = "#0f1b33"; x.fillRect(0, 0, w, h); x.strokeStyle = "#22314f"; x.lineWidth = 1; x.fillStyle = "#9fb0d0"; x.font = '500 12px "Barlow",sans-serif';
    for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4, y = Y(v); x.beginPath(); x.moveTo(L, y); x.lineTo(w - R, y); x.stroke(); x.fillText(fmtY(v), 4, y + 4) }
    for (let i = 0; i <= 6; i++) { const t = t0 + (t1 - t0) * i / 6; x.fillText(fmtX(t), Math.min(X(t) - 16, w - 70), h - 8) }
    if (vol) { const vmax = Math.max(...S.map(p => p[vol] || 0)) || 1, bw = Math.max(1, pw / S.length - 1); x.fillStyle = "#33456b"; S.forEach(p => { const v = (p[vol] || 0) / vmax * (vh - 6); x.fillRect(X(p.t) - bw / 2, T + ph - v, bw, v) }) }
    if (band) { x.fillStyle = "rgba(255,194,26,.18)"; x.beginPath(); S.forEach((p, i) => { const xx = X(p.t), yy = Y(p[band[1]]); i ? x.lineTo(xx, yy) : x.moveTo(xx, yy) });[...S].reverse().forEach(p => x.lineTo(X(p.t), Y(p[band[0]]))); x.closePath(); x.fill() }
    lines.forEach(l => { x.strokeStyle = l.color; x.lineWidth = 2.5; x.beginPath(); let first = true, py = 0; S.forEach(p => { if (!(p[l.k] > 0)) return; const xx = Math.round(X(p.t)), yy = Math.round(Y(p[l.k])); if (first) { x.moveTo(xx, yy); first = false } else { x.lineTo(xx, py); x.lineTo(xx, yy) } py = yy }); x.stroke() });
    if (hover != null) { const p = S[hover], xx = X(p.t); x.strokeStyle = "rgba(255,255,255,.5)"; x.setLineDash([4, 4]); x.beginPath(); x.moveTo(xx, T); x.lineTo(xx, T + ph); x.stroke(); x.setLineDash([]); lines.forEach(l => { if (p[l.k] > 0) { x.fillStyle = l.color; x.fillRect(xx - 4, Y(p[l.k]) - 4, 8, 8); x.strokeStyle = "#000"; x.strokeRect(xx - 4, Y(p[l.k]) - 4, 8, 8) } }) }
  }
  canvas.addEventListener("pointermove", e => {
    if (!S || !geo) return; const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, t = geo.t0 + (mx - geo.L) / geo.pw * (geo.t1 - geo.t0); let best = 0, bd = Infinity; S.forEach((p, i) => { const d = Math.abs(p.t - t); if (d < bd) { bd = d; best = i } }); draw(best); const p = S[best]; tip.hidden = false;
    tip.innerHTML = `${new Date(p.t).toLocaleString("fr-CH", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${lines.map(l => `<br><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${l.color};margin-right:6px"></span>${l.label} <b>${p[l.k] > 0 ? fmtY(p[l.k]) : "–"}</b>`).join("")}${band ? `<br>Min ${fmtY(p[band[0]])} · Max ${fmtY(p[band[1]])}` : ""}${vol ? `<br>Volume ${fmt(p[vol] || 0)}` : ""}`;
    tip.style.left = Math.min(Math.max(8, geo.X(p.t) + 12), r.width - tip.offsetWidth - 8) + "px";
  });
  canvas.addEventListener("pointerleave", () => { tip.hidden = true; draw() });
  addEventListener("resize", () => draw());
  return { set(points) { S = points && points.length > 1 ? points : null; if (!S) msg("Pas assez d'historique pour cet objet."); else draw() }, msg };
}
const xDay = t => new Date(t).toLocaleString("fr-CH", { hour: "2-digit", minute: "2-digit" }), xWeek = t => new Date(t).toLocaleString("fr-CH", { weekday: "short", day: "numeric" }), xMonth = t => new Date(t).toLocaleString("fr-CH", { day: "numeric", month: "short" });

/* =====================================================================
   NAVIGATION : accueil par catégories + menu latéral
   ===================================================================== */
const CATS = [
  ["🤝", "Jouer ensemble", [["sorties", "🗓️", "Sorties de groupe", "Dungeons, Kuudra, Slayers… avec rôles et niveaux"], ["calendrier", "📅", "Calendrier", "Events, Jacob's Contests, Fire Sales, Bingo"], ["guides", "📚", "Guides", "Checklists écrites par le staff"], ["inviter", "🎟️", "Inviter un ami", "Ton lien perso et ta carte d'invitation"]]],
  ["💰", "Économie", [["bazar", "💰", "Bazar", "Prix en direct et graphiques"], ["encheres", "🔨", "Enchères", "Lowest BIN, ventes et frais"], ["flips", "📈", "Flips", "PNJ, Bazar, fusions, copper"], ["craft", "🛠️", "Craft", "Coût, valeur et profit d'un craft"], ["courses", "🛒", "Liste de courses", "Le total de plusieurs objets"], ["alertes", "🔔", "Alertes de prix", "Préviens-moi quand ça baisse"]]],
  ["🔎", "Infos et calculs", [["joueur", "👤", "Fiche joueur", "Skin et liens vers son profil"], ["maire", "🏛️", "Maire", "Avantages et élection"], ["calculs", "🧮", "Calculettes", "Taxes, gemmes, dates SkyBlock"]]],
];
const TOOLS = CATS.flatMap(c => c[2].map(t => t[0]));
const CAT_CLS = ["play", "eco", "info"];
const KEYWORDS = { sorties: "groupe dungeons kuudra slayer party carte", calendrier: "event jacob contest fire sale bingo spooky jerry dark auction", guides: "checklist tuto aide", inviter: "invitation lien recruter ami", bazar: "prix bz graphique bazaar", encheres: "ah bin hôtel ventes auction prix", flips: "argent coins profit npc fusion copper", craft: "recette forge profit ingrédients", courses: "liste total achat", alertes: "notification prix baisse", joueur: "profil skycrypt pseudo skin", maire: "mayor élection vote", calculs: "taxe gemmes date convertir" };
$("side").innerHTML = `<a href="#" class="home-l" data-t="home"><span class="i">🧰</span>Tous les outils</a>` + CATS.map(([i, l, ts], k) => `<div class="cat ${CAT_CLS[k]}">${l}</div>` + ts.map(([id, ic, name]) => `<a href="#${id}" data-t="${id}"><span class="i">${ic}</span>${name}</a>`).join("")).join("");
$("hub").innerHTML = CATS.map(([i, l, ts], k) => `<section class="inv-cat ${CAT_CLS[k]}"><h2><i aria-hidden="true"></i>${l}</h2><div class="inv-grid">${ts.map(([id, ic, name, desc]) => `<a class="it" href="#${id}" data-k="${esc((name + " " + desc + " " + (KEYWORDS[id] || "")).toLowerCase())}"><span class="slot-i" aria-hidden="true">${ic}</span><span><b>${name}</b><small>${desc}</small></span></a>`).join("")}</div></section>`).join("") + `<p class="inv-empty" id="inv-empty" hidden>Aucun outil ne correspond. Essaie « prix », « sortie » ou « Jacob ».</p>`;
$("find").addEventListener("input", () => {
  const q = $("find").value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  let any = false;
  document.querySelectorAll("#hub .it").forEach(a => { const ok = !q || a.dataset.k.normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(q); a.hidden = !ok; any ||= ok });
  document.querySelectorAll("#hub .inv-cat").forEach(c => c.hidden = ![...c.querySelectorAll(".it")].some(a => !a.hidden));
  $("inv-empty").hidden = any;
});
$("find").addEventListener("keydown", e => { if (e.key === "Enter") { const a = document.querySelector("#hub .it:not([hidden])"); if (a) location.hash = a.getAttribute("href") } });

/* ---------- Barre d'action : ce qui se passe en ce moment ---------- */
let cookie = null;
async function loadCookie() {
  try { const j = await getJSON("https://sky.coflnet.com/api/bazaar/BOOSTER_COOKIE/snapshot"); const b = +(j.buyPrice ?? j.buy ?? 0); if (b > 0) cookie = { buy: b } } catch (e) { }
  if (!cookie) try { await loadBZ(); const c = BZ.get("BOOSTER_COOKIE"); if (c) cookie = c } catch (e) { }
  if (cookie && !gemCoin) gemCoin = cookie.buy / 325; renderHome();
}
function hot(id, title, sub) { const el = $(id); el.querySelector("b").innerHTML = title; el.querySelector("small").innerHTML = sub }
function renderHome() {
  if ($("v-home").hidden) return; const now = Date.now();
  const j = jacob.find(c => c.t + 20 * 60000 > now);
  if (j) hot("hot-jacob", j.crops.map(c => `${CROP[c] || ""} ${esc(c)}`).join(" · "), j.t <= now ? `<span class="t">En cours</span>, encore ${dur(j.t + 20 * 60000 - now)}` : `dans <span class="t">${dur(j.t - now)}</span>`);
  else { const h = nextHourly(15, 20 * 60000, now); hot("hot-jacob", "3 cultures au hasard", h.start <= now ? `<span class="t">En cours</span>` : `dans <span class="t">${dur(h.start - now)}</span>`) }
  const evs = events(now).filter(e => !/Jacob|Dark Auction|Cult/.test(e.name) && !e.noTime), ev = evs.find(e => e.start > now) || evs[0];
  if (ev) { const live = ev.start <= now && ev.end > now; hot("hot-event", `${ev.icon} ${esc(ev.name)}`, live ? `<span class="t">En cours</span>, encore ${dur(ev.end - now)}` : `dans <span class="t">${dur(ev.start - now)}</span>`) }
  const me = session.me?.uid, up = outings.filter(o => ts(o.at) > now - 3600000);
  const mine = me && up.find(o => o.players?.[me]), open = up.find(o => Object.keys(o.players || {}).length < o.slots);
  const o = mine || open;
  if (!outLoaded) hot("hot-out", "…", "");
  else if (o) { const [ic, l] = ACTS[o.activity] || ACTS.autre, n = Object.keys(o.players || {}).length; hot("hot-out", `${ic} ${esc(l)}${o.detail ? " " + esc(o.detail) : ""}`, `${mine ? "Tu y vas · " : ""}${esc(relDay(ts(o.at)))} · ${n}/${o.slots} places`) }
  else hot("hot-out", "Aucune sortie prévue", "Propose la première");
  if (cookie) hot("hot-cookie", `${coins(cookie.buy)} coins`, `1 gemme ≈ <span class="t">${coins(cookie.buy / 325)}</span> coins`);
}
document.querySelectorAll(".tool:not(#v-home)").forEach(s => s.insertAdjacentHTML("afterbegin", `<a class="btn small ghost back" href="#">← Tous les outils</a>`));
const loaded = new Set();
const LOADERS = { calendrier: initCalendar, sorties: listenOutings, bazar: initBazaar, encheres: initAH, flips: () => loadFlips(), craft: initCraft, courses: initShop, alertes: initAlerts, joueur: initPlayer, maire: loadElection, calculs: initCalc, guides: listenGuides };
function route() {
  const h = location.hash.slice(1), t = TOOLS.includes(h) ? h : "home";
  document.querySelectorAll(".tool").forEach(s => s.hidden = s.id !== "v-" + t);
  document.querySelector(".tools").classList.toggle("at-home", t === "home");
  if (t === "home") { if (!loaded.has("home")) { loaded.add("home"); listenOutings(); loadCookie(); if (!mayor) loadElection() } renderHome() }
  document.querySelectorAll("#side a").forEach(a => a.setAttribute("aria-current", a.dataset.t === t ? "page" : "false"));
  document.title = (t === "home" ? "Outils" : CATS.flatMap(c => c[2]).find(x => x[0] === t)[2]) + " · 404 RNG not found";
  if (!loaded.has(t) && LOADERS[t]) { loaded.add(t); LOADERS[t]() }
  if (t === "calendrier") renderEvents(true);
  if (t === "sorties") renderOutings();
  scrollTo({ top: 0, behavior: "instant" });
}
addEventListener("hashchange", route);

/* ---------- Réglages ---------- */
$("set-tax").value = String(TAX);
$("set-tax").onchange = () => { TAX = +$("set-tax").value; store("rng.tax", TAX); toast(`Taxe du Bazar : ${String(TAX).replace(".", ",")} %`); renderBazaar(); renderFlips(); renderCraft(); calcTax() };
function notifState() { const s = !("Notification" in window) ? "Non disponible sur ce navigateur." : Notification.permission === "granted" ? "✔ Autorisées sur cet appareil." : Notification.permission === "denied" ? "Bloquées : change-le dans les réglages du navigateur." : "Pour les alertes de prix et les rappels. Elles marchent tant que le site est ouvert (onglet ou appli installée)."; $("set-notif-txt").textContent = s }
$("set-notif").onclick = async () => { await askNotif(); notifState(); if (Notification?.permission === "granted") notify("Notifications activées", "Tu seras prévenu ici pour tes alertes et rappels.", "test") };
notifState();

/* =====================================================================
   HEURE ET CALENDRIER SKYBLOCK
   ===================================================================== */
const EPOCH = 1560275700000, YEAR = 446400000, MONTH = 37200000, DAY = 1200000, SBH = 50000;
const MONTHS = ["Early Spring", "Spring", "Late Spring", "Early Summer", "Summer", "Late Summer", "Early Autumn", "Autumn", "Late Autumn", "Early Winter", "Winter", "Late Winter"];
function sbTime(t = Date.now()) { const e = t - EPOCH, y = Math.floor(e / YEAR), r = e - y * YEAR, m = Math.floor(r / MONTH), r2 = r - m * MONTH, d = Math.floor(r2 / DAY), r3 = r2 - d * DAY, h = Math.floor(r3 / SBH), mi = Math.floor((r3 % SBH) / (SBH / 60)); return { year: y + 1, month: m, day: d + 1, hour: h, min: mi } }
const sbAt = (y, m, d) => EPOCH + (y - 1) * YEAR + m * MONTH + (d - 1) * DAY;
const ord = d => d + (d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th");
const sbLabel = s => `${MONTHS[s.month]} ${ord(s.day)} · ${String(s.hour).padStart(2, "0")}:${String(Math.floor(s.min / 10) * 10).padStart(2, "0")} · An ${s.year}`;
function tickClock() { const t = sbLabel(sbTime()); document.querySelectorAll(".sb-now").forEach(b => b.textContent = t) }

let mayor = null, fireSales = [], bingo = null, jacob = [], jacobCrop = store("rng.crop") || "";
const msT = v => { v = +v; return v && v < 1e12 ? v * 1000 : v };
const CROP = { "Wheat": "🌾", "Carrot": "🥕", "Potato": "🥔", "Pumpkin": "🎃", "Melon": "🍉", "Mushroom": "🍄", "Cactus": "🌵", "Sugar Cane": "🎋", "Nether Wart": "🔴", "Cocoa Beans": "🫘", "Sunflower": "🌻", "Moonflower": "🌙", "Wild Rose": "🌹" };
const YEARLY = [
  { icon: "🐰", name: "Hoppity's Hunt", desc: "Chasse aux œufs de Chocolate Factory", from: [0, 1], to: [2, 31] },
  { icon: "🗳️", name: "Nouveau maire", desc: "Résultats de l'élection", from: [2, 27], to: [2, 27] },
  { icon: "🦁", name: "Traveling Zoo", desc: "Achète un pet légendaire", from: [3, 1], to: [3, 3] },
  { icon: "🎃", name: "Spooky Festival", desc: "Bonbons, Fear Mongerer et Spooky pets", from: [7, 29], to: [7, 31] },
  { icon: "🦁", name: "Traveling Zoo", desc: "Achète un pet légendaire", from: [9, 1], to: [9, 3] },
  { icon: "🎁", name: "Jerry's Workshop ouvert", desc: "L'île d'hiver est accessible", from: [11, 1], to: [11, 31] },
  { icon: "❄️", name: "Season of Jerry", desc: "Défends le Workshop", from: [11, 24], to: [11, 26] },
  { icon: "🎆", name: "New Year Celebration", desc: "Gâteau du Nouvel An gratuit", from: [11, 29], to: [11, 31] },
];
const INFO = {
  "Hoppity's Hunt": ["Tout le printemps SkyBlock (3 mois, environ 31 h réelles).", "Des œufs de lapin apparaissent plusieurs fois par jour SkyBlock sur chaque île. Trouve-les pour débloquer des lapins dans ta Chocolate Factory.", "Astuce : l'Egglocator de Hoppity indique l'œuf le plus proche."],
  "Nouveau maire": ["Le maire élu prend ses fonctions pour toute l'année SkyBlock suivante.", "Vote au bureau de vote du Hub tant qu'il est ouvert. Outil Maire pour voir les votes en direct."],
  "Traveling Zoo": ["Dure 3 jours SkyBlock (1 h réelle).", "Oringo s'installe au Hub et vend un pet différent à chaque passage, de Common à Legendary. Prévois des coins."],
  "Spooky Festival": ["Dure 3 jours SkyBlock (1 h réelle).", "Tuer des monstres et casser des blocs donne des bonbons (Green et Purple Candy) et des Trick or Treat chests.", "Échange tes bonbons chez le Fear Mongerer au Hub contre des objets d'Halloween."],
  "Jerry's Workshop ouvert": ["Tout le mois Late Winter (environ 10 h réelles).", "Le portail du Hub mène à l'île de Jerry : pêche d'hiver, quêtes et préparation de la Season of Jerry."],
  "Season of Jerry": ["Dure 3 jours SkyBlock (1 h réelle).", "Des vagues d'ennemis attaquent le Jerry's Workshop. Défends-le avec les autres joueurs pour gagner des cadeaux et des objets d'hiver."],
  "New Year Celebration": ["Dure 3 jours SkyBlock (1 h réelle).", "Le Baker distribue un New Year Cake gratuit, numéroté par année."],
  "Fishing Festival": ["Les 3 premiers jours de chaque mois SkyBlock, seulement avec Marina (ou un ministre qui a cet avantage).", "En pêchant, des requins apparaissent : Nurse, Blue, Tiger et Great White Shark."],
  "Mythological Ritual": ["Toute l'année du maire Diana (ou de son ministre).", "Achète une Ancestral Spade chez Diana au Hub, équipe un Griffin pet et suis les burrows.", "Les monstres qui en sortent (Minos Inquisitor, Minos Champion…) donnent les drops les plus chers."],
  "Mining Fiesta": ["Pendant le mandat de Cole, plusieurs fiestas sont lancées dans l'année.", "Pendant une fiesta, les drops de minage sont boostés. L'annonce se fait en jeu."],
  "Dark Auction": ["Toutes les heures à :55.", "Sirius met aux enchères des objets rares. Entrée par le Hub avec quelques coins."],
  "Jacob's Farming Contest": ["Toutes les heures à :15, pendant 20 minutes.", "3 cultures sont tirées au hasard. Récolte le plus possible de l'une d'elles pendant le concours.", "Médailles selon ton classement : Bronze (top 60 %), Silver (top 30 %), Gold (top 10 %), Platinum (top 5 %), Diamond (top 2 %). Il faut au moins 100 cultures pour gagner un Jacob's Ticket."],
  "Cult of the Fallen Star": ["Les jours 7, 14, 21 et 28 de chaque mois, de minuit à 6 h SkyBlock (5 minutes réelles).", "Une étoile tombe dans les Dwarven Mines. Mine-la avec les autres joueurs pour gagner de la powder et des bonus."],
};
function nextYearly(e, now) { const y0 = sbTime(now).year; for (let y = y0 - 1; y <= y0 + 1; y++) { const s = sbAt(y, ...e.from), end = sbAt(y, ...e.to) + DAY; if (end > now) return { start: s, end } } return null }
function nextMonthly(days, d, now) { const s0 = sbTime(now); for (let k = 0; k < 14; k++) { let m = s0.month + k, y = s0.year + Math.floor(m / 12); m %= 12; for (const dd of days) { const s = sbAt(y, m, dd); if (s + d > now) return { start: s, end: s + d } } } return null }
function nextHourly(minute, d, now) { const x = new Date(now); x.setMinutes(minute, 0, 0); let s = x.getTime(); if (s + d <= now) s += 3600000; return { start: s, end: s + d } }
function nextJacob(now) { const h = nextHourly(15, 20 * 60000, now); const c = jacob.find(x => x.t + 20 * 60000 > now); if (c && Math.abs(c.t - h.start) < 5 * 60000) return { start: c.t, end: c.t + 20 * 60000, crops: c.crops }; return h }
function events(now) {
  const L = YEARLY.map(e => ({ ...e, ...nextYearly(e, now) }));
  const perks = [...(mayor?.mayor?.perks || []), ...(mayor?.mayor?.minister?.perk ? [mayor.mayor.minister.perk] : [])].map(p => p.name || "").join(" | ");
  const termEnd = (() => { const y = sbTime(now).year; let t = sbAt(y, 2, 27); if (t < now) t = sbAt(y + 1, 2, 27); return t })();
  if (/Fishing Festival/i.test(perks)) L.push({ icon: "🦈", name: "Fishing Festival", desc: "Requins pendant 3 jours (maire Marina)", ...nextMonthly([1], 3 * DAY, now) });
  if (/Mythological Ritual/i.test(perks)) L.push({ icon: "🏺", name: "Mythological Ritual", desc: "Burrows de Diana, toute la saison", start: now - 1, end: termEnd });
  if (/Mining Fiesta/i.test(perks)) L.push({ icon: "⛏️", name: "Mining Fiesta", desc: "Pendant le mandat de Cole (dates non publiées)", start: termEnd, end: termEnd, noTime: true });
  { const nx = nextJacob(now); L.push({ icon: "🌾", name: "Jacob's Farming Contest", desc: nx.crops ? nx.crops.map(c => (CROP[c] || "") + " " + c).join(" · ") : "Chaque heure à :15, pendant 20 minutes", start: nx.start, end: nx.end }) }
  fireSales.forEach(f => L.push({ icon: "🔥", name: "Fire Sale · " + itemName(f.item_id), desc: `${fmt(f.amount)} exemplaires · ${fmt(f.price)} gemmes`, start: f.start, end: f.end, info: ["Une Fire Sale vend un objet cosmétique en quantité limitée, contre des SkyBlock Gems.", `Prix : ${fmt(f.price)} gemmes (≈ ${gemCoin ? coins(f.price * gemCoin) + " coins, voir Calculettes" : "voir Calculettes"}). Stock : ${fmt(f.amount)} exemplaires.`, "Elle se trouve dans le Community Shop pendant la vente."] }));
  if (bingo && bingo.end && msT(bingo.end) > now) L.push({ icon: "🎯", name: "Bingo" + (bingo.name ? " · " + clean(bingo.name) : ""), desc: `${(bingo.goals || []).length} objectifs`, start: msT(bingo.start), end: msT(bingo.end), info: ["Événement mensuel sur un profil Bingo dédié : remplis la grille d'objectifs pour gagner des Bingo Points.", ...(bingo.goals || []).map(g => `${clean(g.name)} : ${clean(g.lore).replace(/\s+/g, " ")}`)] });
  if ($("ev-hourly").checked) {
    L.push({ icon: "🕶️", name: "Dark Auction", desc: "Chaque heure, dans le Hub", ...nextHourly(55, 5 * 60000, now) });
    L.push({ icon: "⭐", name: "Cult of the Fallen Star", desc: "Jours 7, 14, 21 et 28 de chaque mois", ...nextMonthly([7, 14, 21, 28], 6 * SBH, now) });
  }
  const seen = new Set();
  return L.filter(e => e.start && !seen.has(e.name) && seen.add(e.name)).sort((a, b) => (!!a.noTime - !!b.noTime) || ((a.start <= now ? 0 : a.start) - (b.start <= now ? 0 : b.start)));
}
let evKey = ""; const evOpen = new Set();
function jacobTable(now) {
  if (!jacob.length) return `<p class="jac-note">Les cultures de chaque concours n'ont pas pu être chargées. Regarde-les en jeu dans le calendrier SkyBlock.</p>`;
  const up = jacob.filter(c => c.t + 20 * 60000 > now), list = (jacobCrop ? up.filter(c => c.crops.includes(jacobCrop)) : up).slice(0, 10);
  return `<div class="jac"><div class="jac-head"><b>Prochains concours</b><label>Ma culture <select id="jac-crop"><option value="">Toutes</option>${Object.keys(CROP).map(c => `<option ${c === jacobCrop ? "selected" : ""}>${c}</option>`).join("")}</select></label>${jacobCrop ? `<label class="check"><input type="checkbox" id="jac-notif" ${store("rng.cropNotif") ? "checked" : ""}><span>🔔 Me prévenir pour ${esc(jacobCrop)}</span></label>` : ""}</div>
  <ul class="jac-list">${list.map(c => `<li class="${c.t <= now ? "live" : ""}"><span class="t">${c.t <= now ? "En cours" : realDate(c.t)}</span><span class="c">${c.crops.map(x => `<i class="${x === jacobCrop ? "me" : ""}">${CROP[x] || ""} ${esc(x)}</i>`).join("")}</span><span class="d">${c.t <= now ? "" : "dans " + dur(c.t - now)}</span></li>`).join("") || `<li>Aucun concours ${esc(jacobCrop)} prévu dans les données.</li>`}</ul>
  <p class="jac-note">Données : <a href="https://jacobs.strassburger.dev/" target="_blank" rel="noopener">jacobs.strassburger.dev</a></p></div>`;
}
document.addEventListener("change", async e => {
  if (e.target.id === "jac-crop") { jacobCrop = e.target.value; store("rng.crop", jacobCrop); evKey = ""; renderEvents() }
  if (e.target.id === "jac-notif") { if (e.target.checked && !await askNotif()) toast("Le rappel s'affichera seulement dans le site"); store("rng.cropNotif", e.target.checked); toast(e.target.checked ? `Rappel activé pour ${jacobCrop}` : "Rappel désactivé") }
});
function renderEvents(force) {
  if ($("v-calendrier").hidden) return; const now = Date.now();
  const list = events(now).map(e => ({ ...e, live: e.start <= now && e.end > now && !e.noTime, key: "ev:" + e.name + ":" + e.start }));
  const key = list.map(e => e.key + e.live + !!REM[e.key]).join("|") + jacob.length + (ITEMS ? ITEMS.size : 0);
  const when = e => `${e.noTime ? "–" : e.live ? "En cours" : dur(e.start - now)}<small>${e.noTime ? "" : e.live ? "encore " + dur(e.end - now) : "avant le début"}</small>`;
  if (force || key !== evKey) {
    evKey = key;
    $("events").innerHTML = list.map((e, i) => `<details class="ev ${e.live ? "live" : ""}" data-name="${esc(e.name)}" ${evOpen.has(e.name) ? "open" : ""}><summary><span class="ico">${e.icon}</span><div><b>${esc(e.name)}</b><small>${esc(e.desc)}${e.noTime ? "" : ` · ${e.live ? "jusqu'au " + realDate(e.end) : realDate(e.start)}`}</small></div><div class="when" data-i="${i}">${when(e)}</div>${!e.live && !e.noTime ? `<button class="bell" type="button" data-bell="${i}" aria-pressed="${!!REM[e.key]}" title="Me prévenir 5 minutes avant" aria-label="Me prévenir 5 minutes avant">🔔</button>` : "<span></span>"}</summary>${(e.info || INFO[e.name]) ? `<ul class="ev-info">${(e.info || INFO[e.name]).map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}${e.name === "Jacob's Farming Contest" ? jacobTable(now) : ""}</details>`).join("");
    $("events").querySelectorAll("details").forEach(d => d.addEventListener("toggle", () => { d.open ? evOpen.add(d.dataset.name) : evOpen.delete(d.dataset.name) }));
    $("events").querySelectorAll("[data-bell]").forEach(b => b.onclick = async ev => { ev.preventDefault(); const e = list[+b.dataset.bell]; await toggleRem(e.key, e.start, e.name, `Commence dans 5 minutes (${realDate(e.start)})`); evKey = ""; renderEvents() });
  } else $("events").querySelectorAll(".when").forEach(w => { w.innerHTML = when(list[+w.dataset.i]) });
}
$("ev-hourly").onchange = () => renderEvents(true);
async function loadJacob() { try { const j = await getJSON("https://jacobs.strassburger.dev/api/jacobcontests"); jacob = (Array.isArray(j) ? j : []).map(c => ({ t: msT(c.timestamp), crops: (c.cropNames || []).map(String) })).filter(c => c.t && c.crops.length).sort((a, b) => a.t - b.t); evKey = ""; renderEvents() } catch (e) { console.error(e) } }
async function initCalendar() {
  const [f, b] = await Promise.allSettled([getJSON("https://api.hypixel.net/v2/skyblock/firesales"), getJSON("https://api.hypixel.net/v2/resources/skyblock/bingo"), loadItems(), mayor ? null : loadElection(), gemCoin ? null : loadGemValue()]);
  if (f.status === "fulfilled") fireSales = (f.value.sales || []).filter(x => x.end > Date.now());
  if (b.status === "fulfilled" && b.value.success) bingo = b.value;
  evKey = ""; renderEvents();
}

/* =====================================================================
   MAIRE
   ===================================================================== */
const FACES = { aatrox: "⚔️", cole: "⛏️", diana: "🏺", diaz: "💰", finnegan: "🌾", foxy: "🦊", marina: "🦈", paul: "💀", jerry: "🎁", derpy: "🤪", scorpius: "🦂" };
async function loadElection() {
  try { const j = await cached("https://api.hypixel.net/v2/resources/skyblock/election", 300000); if (!j.success) throw 0; mayor = j; renderMayor(); evKey = ""; renderEvents() }
  catch (e) { console.error(e); $("mayor").innerHTML = `<div class="card"><p>Impossible de joindre Hypixel pour l'instant. Réessaie plus tard.</p></div>` }
}
function renderMayor() {
  const m = mayor.mayor; if (!m) return;
  const min = m.minister, cands = (mayor.current?.candidates || []).slice().sort((a, b) => (b.votes || 0) - (a.votes || 0)), total = cands.reduce((a, c) => a + (c.votes || 0), 0) || 1;
  $("mayor").innerHTML = `<div class="two"><div class="card"><div class="mayor"><div class="face">${FACES[(m.name || "").toLowerCase()] || "🏛️"}</div><div style="display:flex;flex-direction:column;gap:10px"><div><span class="kicker">Maire · année ${esc(m.election?.year || "")}</span><h2>${esc(m.name)}</h2></div>${(m.perks || []).map(p => `<div class="perk"><b>${esc(clean(p.name))}</b><p>${esc(clean(p.description))}</p></div>`).join("")}${min ? `<div class="perk" style="border-color:var(--epic)"><b style="color:var(--epic)">Ministre ${esc(min.name)} : ${esc(clean(min.perk?.name))}</b><p>${esc(clean(min.perk?.description))}</p></div>` : ""}</div></div></div>
  <div class="card"><h3>${cands.length ? `Élection en cours · année ${esc(mayor.current.year)}` : "Élection"}</h3>${cands.length ? `<div class="cands">${cands.map(c => `<div class="cand"><span>${esc(c.name)}</span><div class="bar"><i style="width:${Math.round((c.votes || 0) / total * 100)}%"></i></div><em>${Math.round((c.votes || 0) / total * 100)} %</em></div>`).join("")}</div>` : `<p>Le bureau de vote est fermé pour l'instant.</p>`}</div></div>`;
}

/* =====================================================================
   BAZAR
   ===================================================================== */
const BZ_CATS = [["fav", "⭐ Mes favoris"], ["all", "Tout le Bazar"], ["ench", "📖 Enchantements", /^ENCHANTMENT_/], ["ess", "✨ Essences", /^ESSENCE_/], ["shard", "🔮 Shards", /^SHARD_/], ["farm", "🌾 Farming", /WHEAT|CARROT|POTATO|PUMPKIN|MELON|MUSHROOM|CACTUS|SUGAR_CANE|NETHER_STALK|COCOA|SEEDS|HAY_BLOCK|COMPOST|CROPIE|SQUASH|FERMENTO|SUNFLOWER|MOONFLOWER|WILD_ROSE|BOX_OF_SEEDS/], ["mine", "⛏️ Mining", /COAL|IRON|GOLD|DIAMOND|LAPIS|REDSTONE|EMERALD|QUARTZ|OBSIDIAN|COBBLESTONE|MITHRIL|TITANIUM|GLACITE|GEMSTONE|ROUGH_|FLAWED_|FINE_|UMBER|TUNGSTEN|SULPHUR|GLOWSTONE|ICE|SAND|GRAVEL|ENDSTONE|STARFALL|SORROW/], ["combat", "⚔️ Combat", /ROTTEN|BONE|STRING|SPIDER_EYE|GUNPOWDER|ENDER_PEARL|GHAST|SLIME|BLAZE|MAGMA|REVENANT|TARANTULA|WOLF_TOOTH|NULL_|ARACHNE|ENCHANTED_LEATHER|RABBIT|FEATHER|EYE/], ["fish", "🎣 Pêche", /RAW_FISH|SALMON|PUFFERFISH|CLOWNFISH|PRISMARINE|SPONGE|INK_SACK|LILY_PAD|SHARK|CLAY|MAGMAFISH/]];
$("bz-cat").innerHTML = BZ_CATS.map(([k, l]) => `<option value="${k}">${l}</option>`).join("");
let bzFavs = new Set(store("rng.bzfav") || ["ENCHANTED_DIAMOND", "BOOSTER_COOKIE", "RECOMBOBULATOR_3000", "HOT_POTATO_BOOK", "ENCHANTED_GOLD"]);
async function initBazaar() {
  try { await loadBZ(true); $("bz-upd").textContent = "Mis à jour " + new Date(bzAt).toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit" }); renderBazaar() }
  catch (e) { console.error(e); $("bz-body").innerHTML = `<tr><td colspan="5" class="muted">Impossible de joindre Hypixel pour l'instant. Réessaie plus tard.</td></tr>` }
}
const bzMargin = p => bzNet(p.buy) - p.sell;
function renderBazaar() {
  if (!BZ.size) return; const q = $("bz-q").value.trim().toLowerCase(), cat = $("bz-cat").value, def = BZ_CATS.find(c => c[0] === cat);
  let list = [...BZ.values()].filter(p => p.buy > 0 || p.sell > 0).map(p => ({ ...p, name: itemName(p.id) }));
  if (q) list = list.filter(p => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
  else if (cat === "fav") list = list.filter(p => bzFavs.has(p.id));
  else if (def?.[2]) list = list.filter(p => def[2].test(p.id));
  list.sort((a, b) => bzFavs.has(b.id) - bzFavs.has(a.id) || (q || cat === "fav" ? a.name.localeCompare(b.name) : b.vol * Math.max(0, bzMargin(b)) - a.vol * Math.max(0, bzMargin(a))));
  list = list.slice(0, 80);
  $("bz-body").innerHTML = list.length ? list.map(p => { const m = bzMargin(p); return `<tr class="click ${p.id === bzSel ? "sel" : ""}" data-item="${esc(p.id)}"><td><button class="star" type="button" data-fav="${esc(p.id)}" aria-pressed="${bzFavs.has(p.id)}" aria-label="Favori">★</button><span style="color:${itemCol(p.id)}">${esc(p.name)}</span></td><td>${coins(p.buy)}</td><td>${coins(p.sell)}</td><td class="${m > 0 ? "up" : "down"}">${m > 0 ? "+" : ""}${coins(m)}${p.sell > 0 ? ` <small style="display:inline">${Math.round(m / p.sell * 100)} %</small>` : ""}</td><td class="hide-m">${fmt(Math.round(p.vol))}</td></tr>` }).join("") : `<tr><td colspan="5" class="muted">${q ? "Aucun objet trouvé." : "Aucun favori. Cherche un objet et clique sur ★."}</td></tr>`;
}
$("bz-q").addEventListener("input", renderBazaar); $("bz-cat").onchange = renderBazaar;
$("bz-body").onclick = e => { const b = e.target.closest("[data-fav]"); if (b) { const id = b.dataset.fav; bzFavs.has(id) ? bzFavs.delete(id) : bzFavs.add(id); store("rng.bzfav", [...bzFavs]); renderBazaar(); return } const tr = e.target.closest("[data-item]"); if (tr) openBzChart(tr.dataset.item) };
let bzSel = null, bzRange = "day";
const bzChart = makeChart($("bz-canvas"), $("bz-tip"), { lines: [{ k: "buy", color: "#ffc21a", label: "Achat" }, { k: "sell", color: "#3ddc6a", label: "Vente" }], vol: "vol", fmtX: t => bzRange === "day" ? xDay(t) : xWeek(t) });
async function openBzChart(id) {
  bzSel = id; renderBazaar(); $("bz-chart").hidden = false; $("bz-ch-name").textContent = itemName(id); $("bz-ch-name").style.color = itemCol(id); $("bz-kpis").innerHTML = "";
  const key = id + "|" + bzRange; bzChart.msg("Chargement de l'historique…"); $("bz-chart").scrollIntoView({ behavior: "smooth", block: "nearest" });
  try {
    const data = await cached(`https://sky.coflnet.com/api/bazaar/${encodeURIComponent(id)}/history/${bzRange}`, 300000);
    if (bzSel + "|" + bzRange !== key) return;
    const S = (Array.isArray(data) ? data : []).map(x => ({ t: isoT(x.timestamp), buy: +(x.buy ?? 0), sell: +(x.sell ?? 0), vol: (+x.buyVolume || 0) + (+x.sellVolume || 0) })).filter(p => p.t && (p.buy > 0 || p.sell > 0)).sort((a, b) => a.t - b.t);
    const cur = BZ.get(id);
    if (S.length > 1) { const first = S[0], last = S[S.length - 1], ch = first.buy ? ((last.buy - first.buy) / first.buy * 100) : 0; $("bz-kpis").innerHTML = `<div><span>Achat immédiat</span><b>${coins(cur?.buy ?? last.buy)}</b></div><div><span>Vente immédiate</span><b>${coins(cur?.sell ?? last.sell)}</b></div><div><span>Variation ${bzRange === "day" ? "24 h" : "7 j"}</span><b class="${ch >= 0 ? "up" : "down"}">${ch >= 0 ? "+" : ""}${ch.toFixed(1).replace(".", ",")} %</b></div><div><span>Marge après taxe</span><b class="${cur && bzMargin(cur) > 0 ? "up" : "down"}">${cur ? coins(bzMargin(cur)) : "–"}</b></div>` }
    bzChart.set(S);
  } catch (e) { console.error(e); bzChart.msg("Historique indisponible pour l'instant.") }
}
$("bz-range").onclick = e => { const b = e.target.closest("[data-r]"); if (!b) return; bzRange = b.dataset.r; document.querySelectorAll("#bz-range button").forEach(x => x.setAttribute("aria-pressed", x === b)); if (bzSel) openBzChart(bzSel) };
$("bz-ch-x").onclick = () => { bzSel = null; $("bz-chart").hidden = true; renderBazaar() };
$("bz-alert").onclick = () => { if (bzSel) newAlertFor(bzSel, "bz-buy", BZ.get(bzSel)?.buy) };

/* =====================================================================
   HÔTEL DES VENTES
   ===================================================================== */
let ahSel = null, ahRange = "week", ahFavs = store("rng.ahfav") || ["HYPERION", "TERMINATOR", "JUJU_SHORTBOW", "GOLDEN_DRAGON", "SHADOW_ASSASSIN_CHESTPLATE"];
const ahChart = makeChart($("ah-canvas"), $("ah-tip"), { lines: [{ k: "avg", color: "#ffc21a", label: "Prix moyen" }], band: ["min", "max"], vol: "vol", fmtX: t => ahRange === "week" ? xWeek(t) : xMonth(t) });
async function initAH() { itemSearch($("ah-q"), $("ah-sug"), openAH); await loadItems(); renderAHFavs() }
function renderAHFavs() { $("ah-favs").innerHTML = ahFavs.map(id => `<button type="button" class="chip-b" data-ahf="${esc(id)}" style="color:${itemCol(id)}">${esc(itemName(id))}</button>`).join("") }
$("ah-favs").onclick = e => { const b = e.target.closest("[data-ahf]"); if (b) openAH(b.dataset.ahf) };
async function openAH(id) {
  ahSel = id; $("ah-item").hidden = false; $("ah-name").textContent = itemName(id); $("ah-name").style.color = itemCol(id);
  $("ah-star").setAttribute("aria-pressed", ahFavs.includes(id)); $("ah-kpis").innerHTML = ""; $("ah-fees").textContent = ""; $("ah-bins").innerHTML = `<li class="muted">Chargement…</li>`; $("ah-sold").innerHTML = `<li class="muted">Chargement…</li>`;
  ahChart.msg("Chargement de l'historique…"); $("ah-item").scrollIntoView({ behavior: "smooth", block: "nearest" });
  const T = encodeURIComponent(id);
  const [bins, sold, hist] = await Promise.allSettled([cached(`https://sky.coflnet.com/api/auctions/tag/${T}/active/bin`), cached(`https://sky.coflnet.com/api/auctions/tag/${T}/sold`), cached(`https://sky.coflnet.com/api/item/price/${T}/history/${ahRange}`, 600000)]);
  if (ahSel !== id) return;
  const B = bins.status === "fulfilled" && Array.isArray(bins.value) ? bins.value.filter(a => a.bin !== false).sort((a, b) => a.startingBid - b.startingBid) : [];
  const S = sold.status === "fulfilled" && Array.isArray(sold.value) ? sold.value.slice().sort((a, b) => isoT(b.end) - isoT(a.end)).slice(0, 10) : [];
  const H = hist.status === "fulfilled" && Array.isArray(hist.value) ? hist.value.map(p => ({ t: isoT(p.time), avg: +p.avg || 0, min: +p.min || 0, max: +p.max || 0, vol: +p.volume || 0 })).filter(p => p.t && p.avg > 0).sort((a, b) => a.t - b.t) : [];
  const tot = H.reduce((a, p) => a + p.vol, 0), avg = tot ? H.reduce((a, p) => a + p.avg * p.vol, 0) / tot : 0, days = H.length ? Math.max(1, (H[H.length - 1].t - H[0].t) / 864e5) : 1;
  $("ah-kpis").innerHTML = `<div><span>Lowest BIN</span><b>${B[0] ? coins(B[0].startingBid) : "–"}</b></div><div><span>2e BIN</span><b>${B[1] ? coins(B[1].startingBid) : "–"}</b></div><div><span>Prix moyen ${ahRange === "week" ? "7 j" : "30 j"}</span><b>${avg ? coins(avg) : "–"}</b></div><div><span>Ventes / jour</span><b>${H.length ? fmt(Math.round(tot / days)) : "–"}</b></div>`;
  if (B[0]) { const p = B[0].startingBid, f = ahFees(p); $("ah-fees").innerHTML = `Si tu vends au Lowest BIN (${coins(p)}) : frais de mise en vente ${f.listRate * 100} % (${coins(f.list)})${f.claim ? ` + taxe de retrait 1 % (${coins(f.claim)})` : ""} → <b>tu touches ${coins(f.net)}</b>. Avec le maire Derpy, la taxe de retrait augmente.` }
  const ends = s => { const ms = isoT(s) - Date.now(); return ms > 0 ? "finit dans " + dur(ms) : "terminée" };
  $("ah-bins").innerHTML = B.length ? B.slice(0, 6).map(a => `<li><span class="grow"><b style="color:${TIER_COL[a.tier] || "#132341"}">${esc(a.itemName)}</b>${a.count > 1 ? ` ×${a.count}` : ""}<small>${esc(ends(a.end))}</small></span><b class="price">${coins(a.startingBid)}</b></li>`).join("") : `<li class="muted">Aucun BIN en vente.</li>`;
  $("ah-sold").innerHTML = S.length ? S.map(a => `<li><span class="grow"><b style="color:${TIER_COL[a.tier] || "#132341"}">${esc(a.itemName)}</b><small>${esc(ago(new Date(isoT(a.end))))}${a.bin ? " · BIN" : " · enchère"}</small></span><b class="price">${coins(a.highestBidAmount || a.startingBid)}</b></li>`).join("") : `<li class="muted">Pas de vente récente.</li>`;
  if (hist.status !== "fulfilled") ahChart.msg("Historique indisponible pour l'instant."); else ahChart.set(H);
}
$("ah-range").onclick = e => { const b = e.target.closest("[data-r]"); if (!b) return; ahRange = b.dataset.r; document.querySelectorAll("#ah-range button").forEach(x => x.setAttribute("aria-pressed", x === b)); if (ahSel) openAH(ahSel) };
$("ah-star").onclick = () => { if (!ahSel) return; ahFavs = ahFavs.includes(ahSel) ? ahFavs.filter(x => x !== ahSel) : [ahSel, ...ahFavs].slice(0, 16); store("rng.ahfav", ahFavs); $("ah-star").setAttribute("aria-pressed", ahFavs.includes(ahSel)); renderAHFavs() };
$("ah-alert").onclick = async () => { if (ahSel) newAlertFor(ahSel, "ah", await lowestBin(ahSel).catch(() => null)) };

/* =====================================================================
   FLIPS (taxe déduite)
   ===================================================================== */
let flipMode = "npc"; const flipData = {};
const FLIP_HELP = { npc: "Achète l'objet chez le PNJ, revends-le au Bazar. Profit = prix de vente moins la taxe, moins le prix du PNJ. Classé par profit × volume.", bz: "Place un ordre d'achat, puis une offre de vente : tu gagnes l'écart entre les deux, moins la taxe. Classé par profit × volume, pour éviter les objets qui ne se vendent pas.", fusion: "Fusionne des shards à la Fusion Machine : coût des shards au Bazar contre la valeur des shards obtenus, taxe déduite.", copper: "Le copper sert dans le Garden (SkyMart). Plus le chiffre « coins par copper » est bas, mieux c'est. Pas de taxe : tu achètes seulement." };
const FLIP_URL = { npc: "https://sky.coflnet.com/api/flip/npc", fusion: "https://sky.coflnet.com/api/flip/fusion", copper: "https://sky.coflnet.com/api/flip/copper" };
async function loadFlips(force) {
  const m = flipMode; $("fl-help").textContent = FLIP_HELP[m]; $("fl-body").innerHTML = `<tr><td colspan="5" class="muted">Chargement…</td></tr>`;
  try { if (force || !flipData[m]) { await loadItems(); flipData[m] = { at: Date.now(), rows: m === "bz" ? [...(await loadBZ(force)).values()] : await getJSON(FLIP_URL[m]) } } renderFlips() }
  catch (e) { console.error(e); $("fl-body").innerHTML = `<tr><td colspan="5" class="muted">Impossible de charger les données pour l'instant. Réessaie plus tard.</td></tr>` }
}
function renderFlips() {
  const m = flipMode, d = flipData[m]; if (!d) return; const minVol = +$("fl-vol").value || 0; let rows = Array.isArray(d.rows) ? d.rows : [];
  $("fl-upd").textContent = "Mis à jour " + new Date(d.at).toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit" });
  const head = { npc: ["Objet", "Acheter au PNJ", "Revendre (Bazar)", "Profit / unité", "Volume"], bz: ["Objet", "Ordre d'achat à", "Offre de vente à", "Profit / unité", "Volume semaine"], fusion: ["Fusion", "Coût des shards", "Valeur (taxe déduite)", "Profit", "Volume"], copper: ["Objet à analyser", "Prix", "Copper obtenu", "Coins par copper", "Volume"] }[m];
  $("fl-head").innerHTML = `<tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>`;
  let html = [];
  if (m === "npc") html = rows.map(r => ({ ...r, net: bzNet(r.sellPrice || 0) - (r.npcBuyPrice ?? Infinity) })).filter(r => r.net > 0 && (r.volume || 0) >= minVol).sort((a, b) => b.net * Math.min(b.volume || 0, 1e6) - a.net * Math.min(a.volume || 0, 1e6)).slice(0, 40).map(r => `<tr><td><b style="color:${itemCol(r.itemId)}">${esc(r.itemName || itemName(r.itemId))}</b><small>chez ${esc(r.npcName || "PNJ")}</small></td><td>${coins(r.npcBuyPrice)}</td><td>${coins(r.sellPrice || 0)}</td><td class="up">+${coins(r.net)}</td><td>${fmt(Math.round(r.volume || 0))}</td></tr>`);
  if (m === "bz") html = rows.map(p => ({ ...p, net: bzMargin(p) })).filter(p => p.net > 0 && p.sell > 0 && p.vol >= Math.max(minVol, 1) && p.net / p.sell < 2).sort((a, b) => b.net * Math.min(b.vol, 1e6) - a.net * Math.min(a.vol, 1e6)).slice(0, 40).map(p => `<tr><td><b style="color:${itemCol(p.id)}">${esc(itemName(p.id))}</b><small>${Math.round(p.net / p.sell * 100)} % de marge</small></td><td>${coins(p.sell)}</td><td>${coins(p.buy)}</td><td class="up">+${coins(p.net)}</td><td>${fmt(Math.round(p.vol))}</td></tr>`);
  if (m === "fusion") html = rows.map(r => ({ ...r, net: bzNet(r.outputValue || 0) - (r.inputCost || 0) })).filter(r => r.net > 0 && (r.volume || 0) >= minVol).sort((a, b) => b.net - a.net).slice(0, 40).map(r => `<tr><td><b>${Object.entries(r.inputs || {}).map(([k, n]) => `${n}× ${esc(itemName(k))}`).join(" + ")}</b><small>→ ${r.outputCount || 1}× ${esc(itemName(r.output))}</small></td><td>${coins(r.inputCost || 0)}</td><td>${coins(bzNet(r.outputValue || 0))}</td><td class="up">+${coins(r.net)}</td><td>${fmt(Math.round(r.volume || 0))}</td></tr>`);
  if (m === "copper") html = rows.filter(r => r.copperPerCoin > 0 && (r.volume || 0) >= minVol).sort((a, b) => b.copperPerCoin - a.copperPerCoin).slice(0, 40).map(r => `<tr><td><b style="color:${itemCol(r.itemTag)}">${esc(itemName(r.itemTag))}</b><small>analyse : ${coins(r.analyzeCost || 0)}</small></td><td>${coins(r.buyPrice || 0)}</td><td>${fmt(r.copperYield || 0)}</td><td class="up">${coins(1 / r.copperPerCoin)}</td><td>${fmt(Math.round(r.volume || 0))}</td></tr>`);
  $("fl-body").innerHTML = html.length ? html.join("") : `<tr><td colspan="5" class="muted">Aucun flip rentable avec ce volume minimum.</td></tr>`;
}
$("fl-mode").onclick = e => { const b = e.target.closest("[data-m]"); if (!b) return; flipMode = b.dataset.m; document.querySelectorAll("#fl-mode button").forEach(x => x.setAttribute("aria-pressed", x === b)); loadFlips() };
$("fl-vol").onchange = renderFlips; $("fl-refresh").onclick = () => loadFlips(true);

/* =====================================================================
   CRAFT (recettes NotEnoughUpdates)
   ===================================================================== */
const NEU = id => `https://raw.githubusercontent.com/NotEnoughUpdates/NotEnoughUpdates-REPO/master/items/${encodeURIComponent(id)}.json`;
let crTrail = [], crState = null, crBuy = "instant", crSell = "instant";
function initCraft() { itemSearch($("cr-q"), $("cr-sug"), id => { crTrail = []; openCraft(id) }); loadBZ().catch(() => { }) }
function parseIng(s) { const m = String(s).match(/^([^:]+):(\d+(?:\.\d+)?)$/); return m ? { id: m[1], n: +m[2] } : s ? { id: String(s), n: 1 } : null }
function recipeOf(j) {
  const sum = arr => { const map = new Map(); arr.filter(Boolean).forEach(x => map.set(x.id, (map.get(x.id) || 0) + x.n)); return [...map].map(([id, n]) => ({ id, n })) };
  if (j.recipe && typeof j.recipe === "object") { const ing = Object.entries(j.recipe).filter(([k]) => /^[ABC][123]$/.test(k)).map(([, v]) => parseIng(v)); return { type: "Établi", count: +j.recipe.count || 1, ings: sum(ing) } }
  const rs = Array.isArray(j.recipes) ? j.recipes : []; const r = rs.find(x => x.type === "crafting" || !x.type) || rs.find(x => x.type === "forge") || rs.find(x => Array.isArray(x.inputs));
  if (!r) return null;
  const ing = Array.isArray(r.inputs) ? r.inputs.map(parseIng) : Object.entries(r).filter(([k]) => /^[ABC][123]$/.test(k)).map(([, v]) => parseIng(v));
  return { type: r.type === "forge" ? "Forge" : r.type === "katgrade" ? "Kat" : r.type === "npc_shop" ? "PNJ" : "Établi", count: +r.count || 1, duration: +r.duration || 0, ings: sum(ing) };
}
const bzKey = id => { if (BZ.has(id)) return id; const m = id.match(/^([A-Z_]+);(\d+)$/); if (m && BZ.has(`ENCHANTMENT_${m[1]}_${m[2]}`)) return `ENCHANTMENT_${m[1]}_${m[2]}`; return null };
async function priceOf(id, side) {
  if (id === "SKYBLOCK_COIN") return { p: 1, src: "Coins" };
  const k = bzKey(id); if (k) { const b = BZ.get(k); return { p: side === "buy" ? (crBuy === "instant" ? b.buy : b.sell) : (crSell === "instant" ? b.sell : b.buy), src: "Bazar", bz: true } }
  if (/;/.test(id)) return { p: null, src: "–" };
  try { const p = await lowestBin(id); return p ? { p, src: "Enchères", ah: true } : { p: null, src: "–" } } catch (e) { return { p: null, src: "–" } }
}
async function openCraft(id) {
  crTrail.push(id); renderTrail();
  $("cr-out").innerHTML = `<div class="empty">Chargement de la recette…</div>`;
  try {
    await loadBZ().catch(() => { });
    let j; try { j = await cached(NEU(id), 3600000) } catch (e) { j = null }
    const rec = j && recipeOf(j);
    if (!rec || !rec.ings.length) { $("cr-out").innerHTML = `<div class="card"><h3 style="color:${itemCol(id)}">${esc(itemName(id))}</h3><p>Pas de recette de craft connue pour cet objet (il se drop, s'achète ou se fabrique autrement).</p></div>`; crState = null; return }
    const ings = await Promise.all(rec.ings.map(async x => ({ ...x, ...(await priceOf(x.id, "buy")) })));
    const out = await priceOf(id, "sell");
    crState = { id, rec, ings, out }; renderCraft();
  } catch (e) { console.error(e); $("cr-out").innerHTML = `<div class="empty">Impossible de charger cette recette pour l'instant.</div>` }
}
function renderTrail() { $("cr-trail").innerHTML = crTrail.map((id, i) => `${i ? "<span class=muted>›</span>" : ""}<button type="button" class="chip-b" data-trail="${i}" style="color:${itemCol(id)}">${esc(itemName(id))}</button>`).join("") }
$("cr-trail").onclick = e => { const b = e.target.closest("[data-trail]"); if (!b) return; const i = +b.dataset.trail, id = crTrail[i]; crTrail = crTrail.slice(0, i); openCraft(id) };
function renderCraft() {
  if (!crState) return; const { id, rec, ings, out } = crState;
  const cost = ings.reduce((a, x) => a + (x.p ?? 0) * x.n, 0), missing = ings.some(x => x.p == null);
  const gross = out.p != null ? out.p * rec.count : null;
  const net = gross == null ? null : out.bz ? bzNet(gross) : out.ah ? ahFees(out.p).net * rec.count : gross;
  const profit = net == null ? null : net - cost, perH = profit != null && rec.duration ? profit / (rec.duration / 3600) : null;
  $("cr-out").innerHTML = `<div class="card">
    <div class="craft-head"><div><span class="kicker">${esc(rec.type)}${rec.duration ? " · " + dur(rec.duration * 1000) : ""}</span><h3 style="color:${itemCol(id)};font-size:26px">${rec.count > 1 ? rec.count + "× " : ""}${esc(itemName(id))}</h3></div>
      <div class="cta"><div class="seg" id="cr-buy"><button type="button" data-v="instant" aria-pressed="${crBuy === "instant"}">⚡ Achat immédiat</button><button type="button" data-v="order" aria-pressed="${crBuy === "order"}">📝 Ordres d'achat</button></div>${out.bz ? `<div class="seg" id="cr-sell"><button type="button" data-v="instant" aria-pressed="${crSell === "instant"}">Vente immédiate</button><button type="button" data-v="offer" aria-pressed="${crSell === "offer"}">Offre de vente</button></div>` : ""}</div></div>
    <div class="profit-box"><div><span>Coût des ingrédients</span><b>${coins(cost)}${missing ? " +?" : ""}</b></div><div><span>Valeur ${out.bz ? "(taxe déduite)" : out.ah ? "(frais déduits)" : ""}</span><b>${net == null ? "–" : coins(net)}</b></div><div><span>Profit</span><b class="${profit > 0 ? "up" : "down"}">${profit == null ? "–" : (profit > 0 ? "+" : "") + coins(profit)}</b></div><div><span>${perH != null ? "Profit / heure" : "Vendu sur"}</span><b>${perH != null ? coins(perH) : esc(out.src)}</b></div></div>
    ${missing ? `<p class="fee-note">⚠️ Certains ingrédients n'ont pas de prix (objet de PNJ, vanilla ou pet) : le coût réel est un peu plus haut.</p>` : ""}
    <div class="tablebox"><table class="tbl"><thead><tr><th>Ingrédient</th><th>Quantité</th><th>Prix unitaire</th><th>Total</th><th>Où l'acheter</th></tr></thead><tbody>${ings.map(x => `<tr><td><button class="ing" type="button" data-ing="${esc(x.id)}" style="color:${itemCol(x.id)}">${esc(x.id === "SKYBLOCK_COIN" ? "Coins" : itemName(x.id))}</button></td><td>${fmt(x.n)}</td><td>${x.p == null ? "–" : coins(x.p)}</td><td>${x.p == null ? "–" : coins(x.p * x.n)}</td><td>${esc(x.src)}</td></tr>`).join("")}</tbody></table></div>
    <p class="legend">Recettes : <a href="https://github.com/NotEnoughUpdates/NotEnoughUpdates-REPO" target="_blank" rel="noopener">NotEnoughUpdates</a> · prix : Hypixel et Coflnet</p></div>`;
}
$("cr-out").onclick = async e => {
  const g = e.target.closest("[data-ing]"); if (g) { openCraft(g.dataset.ing); return }
  const b = e.target.closest("#cr-buy [data-v],#cr-sell [data-v]"); if (!b || !crState) return;
  if (b.closest("#cr-buy")) crBuy = b.dataset.v; else crSell = b.dataset.v;
  const id = crState.id; crTrail.pop(); openCraft(id);
};

/* =====================================================================
   LISTE DE COURSES
   ===================================================================== */
let shop = store("rng.shop") || [], shopMode = "instant";
function initShop() {
  const q = new URLSearchParams(location.search).get("c");
  if (q) { shop = q.split(",").map(x => { const [id, n] = x.split("*"); return { id, n: Math.max(1, +n || 1) } }).filter(x => /^[A-Z0-9_:;]+$/.test(x.id)).slice(0, 50); store("rng.shop", shop); history.replaceState(null, "", location.pathname + "#courses") }
  itemSearch($("sh-q"), $("sh-sug"), id => { const f = shop.find(x => x.id === id); f ? f.n++ : shop.push({ id, n: 1 }); store("rng.shop", shop); renderShop() }, { bazaarOnly: true });
  loadBZ().then(renderShop).catch(() => { $("sh-body").innerHTML = `<tr><td colspan="5" class="muted">Impossible de charger le Bazar.</td></tr>` });
  renderShop();
}
function renderShop() {
  let total = 0;
  $("sh-body").innerHTML = shop.length ? shop.map((x, i) => { const b = BZ.get(x.id), p = b ? (shopMode === "instant" ? b.buy : b.sell) : null; if (p) total += p * x.n; return `<tr><td><span style="color:${itemCol(x.id)}">${esc(itemName(x.id))}</span></td><td><input type="number" min="1" value="${x.n}" data-n="${i}" aria-label="Quantité"></td><td>${p ? coins(p) : "–"}</td><td>${p ? coins(p * x.n) : "–"}</td><td><button class="btn small ghost" type="button" data-rm="${i}" aria-label="Retirer">✕</button></td></tr>` }).join("") : `<tr><td colspan="5" class="muted">Ta liste est vide. Cherche un objet au-dessus pour l'ajouter.</td></tr>`;
  $("sh-total").textContent = coins(total);
}
$("sh-body").addEventListener("change", e => { const i = e.target.dataset.n; if (i == null) return; shop[i].n = Math.max(1, Math.round(+e.target.value || 1)); store("rng.shop", shop); renderShop() });
$("sh-body").addEventListener("click", e => { const b = e.target.closest("[data-rm]"); if (!b) return; shop.splice(+b.dataset.rm, 1); store("rng.shop", shop); renderShop() });
$("sh-mode").onclick = e => { const b = e.target.closest("[data-m]"); if (!b) return; shopMode = b.dataset.m; document.querySelectorAll("#sh-mode button").forEach(x => x.setAttribute("aria-pressed", x === b)); renderShop() };
$("sh-share").onclick = () => { if (!shop.length) return toast("La liste est vide", true); copy(`${SITE}membres.html?c=${shop.map(x => x.id + "*" + x.n).join(",")}#courses`) };
$("sh-clear").onclick = () => { shop = []; store("rng.shop", shop); renderShop() };

/* =====================================================================
   ALERTES DE PRIX
   ===================================================================== */
let alerts = store("rng.alerts") || [], alItem = null, alStarted = false;
const MKT = { "bz-buy": "Bazar · achat immédiat", "bz-sell": "Bazar · vente immédiate", "ah": "Enchères · Lowest BIN" };
function initAlerts() { itemSearch($("al-q"), $("al-sug"), id => pickAlert(id)); renderAlerts(); startAlerts() }
function pickAlert(id) { alItem = id; $("al-item").innerHTML = `Objet : <b style="color:${itemCol(id)}">${esc(itemName(id))}</b>`; $("al-mkt").value = BZ.has(id) ? "bz-buy" : "ah" }
function newAlertFor(id, mkt, cur) { location.hash = "alertes"; setTimeout(() => { pickAlert(id); $("al-mkt").value = mkt; $("al-op").value = "below"; if (cur) $("al-price").value = coins(cur * .95).replace(",", ".").replace(/ ([kMB])$/, (m, u) => u.toLowerCase()).replace(" ", ""); $("al-price").focus() }, 50) }
$("al-form").addEventListener("submit", async e => {
  e.preventDefault(); const err = $("al-err"); err.textContent = "";
  if (!alItem) return err.textContent = "Choisis d'abord un objet.";
  const price = parseCoins($("al-price").value); if (!(price > 0)) return err.textContent = "Prix invalide (ex. 3.5m, 250k, 1200).";
  if (alerts.length >= 15) return err.textContent = "Maximum 15 alertes.";
  alerts.push({ id: Date.now().toString(36), item: alItem, mkt: $("al-mkt").value, op: $("al-op").value, price, hit: 0, cur: null });
  store("rng.alerts", alerts); $("al-price").value = ""; await askNotif(); notifState(); toast("Alerte créée"); renderAlerts(); checkAlerts();
});
function renderAlerts() {
  $("al-list").innerHTML = alerts.length ? alerts.map(a => { const ok = a.cur != null && (a.op === "below" ? a.cur <= a.price : a.cur >= a.price); return `<li><span class="grow"><b style="color:${itemCol(a.item)}">${esc(itemName(a.item))}</b><small>${MKT[a.mkt]} ${a.op === "below" ? "sous" : "au-dessus de"} ${coins(a.price)} · actuel : ${a.cur == null ? "…" : coins(a.cur)}${a.hit ? " · déclenchée " + ago(new Date(a.hit)) : ""}</small></span>${ok ? `<span class="pill accepted">Atteint</span>` : `<span class="pill new">En attente</span>`}<button class="btn small ghost" type="button" data-al="${a.id}" aria-label="Supprimer">✕</button></li>` }).join("") : `<li class="muted">Aucune alerte. Crée-en une à droite, ou depuis le Bazar et les Enchères (bouton 🔔).</li>`;
}
$("al-list").onclick = e => { const b = e.target.closest("[data-al]"); if (!b) return; alerts = alerts.filter(a => a.id !== b.dataset.al); store("rng.alerts", alerts); renderAlerts() };
async function checkAlerts() {
  if (!alerts.length) return;
  try { if (alerts.some(a => a.mkt !== "ah")) await loadBZ(true) } catch (e) { }
  for (const a of alerts) {
    try { a.cur = a.mkt === "ah" ? await lowestBin(a.item, true) : (BZ.get(a.item)?.[a.mkt === "bz-buy" ? "buy" : "sell"] ?? null) } catch (e) { }
    const ok = a.cur != null && (a.op === "below" ? a.cur <= a.price : a.cur >= a.price);
    if (ok && Date.now() - (a.hit || 0) > 30 * 60000) { a.hit = Date.now(); notify(`${itemName(a.item)} : ${coins(a.cur)}`, `${MKT[a.mkt]} ${a.op === "below" ? "sous" : "au-dessus de"} ton prix (${coins(a.price)})`, "al-" + a.id) }
  }
  store("rng.alerts", alerts); renderAlerts();
}
function startAlerts() { if (alStarted) return; alStarted = true; checkAlerts(); setInterval(checkAlerts, 120000) }
if (alerts.length) { loadItems().then(startAlerts) } // les alertes tournent dès que la page Outils est ouverte

/* =====================================================================
   FICHE JOUEUR
   ===================================================================== */
let users = [], grades = { ...DEFAULT_GRADES };
onSnapshot(doc(fb.db, "settings", "grades"), s => { grades = { ...DEFAULT_GRADES, ...(s.data()?.names || {}) } }, console.error);
onSnapshot(query(collection(fb.db, "users"), limit(500)), s => { users = s.docs.map(d => ({ id: d.id, ...d.data() })); if (session.user) session.user = { ...session.user, ...(users.find(u => u.id === session.user.id) || {}) }; renderTop(); renderInviter(); renderMembersChips() }, console.error);
function renderMembersChips() { if (!$("pl-members")) return; $("pl-members").innerHTML = [...users].sort((a, b) => (b.ok || 0) - (a.ok || 0)).slice(0, 14).map(u => `<button type="button" class="chip-b" data-pl="${esc(u.pseudo)}">${esc(u.pseudo)}</button>`).join("") }
function initPlayer() { renderMembersChips(); const q = new URLSearchParams(location.search).get("j"); if (q && PSEUDO.test(q)) showPlayer(q) }
$("pl-members").onclick = e => { const b = e.target.closest("[data-pl]"); if (b) showPlayer(b.dataset.pl) };
$("pl-form").addEventListener("submit", e => { e.preventDefault(); const p = $("pl-q").value.trim(); if (!PSEUDO.test(p)) return toast("Pseudo invalide", true); showPlayer(p) });
async function showPlayer(name) {
  $("pl-out").innerHTML = `<div class="empty">Recherche de ${esc(name)}…</div>`;
  let mc = null; try { const j = await getJSON(`https://playerdb.co/api/player/minecraft/${encodeURIComponent(name)}`); if (j.success) mc = { name: j.data.player.username, uuid: j.data.player.raw_id } } catch (e) { }
  if (!mc) { $("pl-out").innerHTML = `<div class="card"><p>Aucun compte Minecraft ne s'appelle « ${esc(name)} ».</p></div>`; return }
  const u = users.find(x => x.pseudo?.toLowerCase() === mc.name.toLowerCase() || x.uuid === mc.uuid);
  const n = encodeURIComponent(mc.name);
  const links = [["SkyCrypt", `https://sky.shiiyu.moe/stats/${n}`, "Équipement, skills, slayers"], ["SkyKings", `https://skykings.net/profilestats/${n}`, "Networth et classements"], ["Plancke", `https://plancke.io/hypixel/player/stats/${n}`, "Stats Hypixel, guilde"], ["Elite", `https://eliteskyblock.com/@${n}`, "Farming et Jacob"], ["NameMC", `https://namemc.com/profile/${n}`, "Skins et anciens pseudos"]];
  const outs = outings.filter(o => Object.values(o.players || {}).some(p => (typeof p === "string" ? p : p.p)?.toLowerCase() === mc.name.toLowerCase()) && ts(o.at) > Date.now());
  $("pl-out").innerHTML = `<div class="card"><div class="player-card"><img class="body" src="https://mc-heads.net/body/${mc.uuid}/240" alt="Skin de ${esc(mc.name)}"><div style="display:flex;flex-direction:column;gap:12px">
    <div><span class="kicker">${u ? "Membre de la guilde" : "Joueur"}</span><h2>${u ? nameHtml(u) : esc(mc.name)}</h2><small class="muted" style="font-family:var(--f-mono)">${esc(mc.uuid)}</small></div>
    ${u ? `<div class="kpis"><div><span>Grade Défis</span><b>${esc(u.title || grades[palier(u.ok)] || "Nouveau")}</b></div><div><span>Défis réussis</span><b>${fmt(u.ok)}</b></div><div><span>Meilleure série</span><b>${fmt(u.best || 0)} j</b></div><div><span>Duels gagnés</span><b>${fmt(u.duelsWon || 0)}</b></div></div>` : ""}
    <div class="links-grid">${links.map(([l, h, d]) => `<a class="btn ghost" href="${h}" target="_blank" rel="noopener"><span>${l} ↗</span><small>${d}</small></a>`).join("")}</div>
    ${outs.length ? `<p>🗓️ Inscrit à ${outs.length} sortie(s) : ${outs.map(o => `<a href="?s=${o.id}#sorties">${esc(ACTS[o.activity]?.[1] || "Sortie")} ${esc(realDate(ts(o.at)))}</a>`).join(", ")}</p>` : ""}
    <div class="cta"><button class="btn small ghost" type="button" data-copy="${SITE}membres.html?j=${n}#joueur">🔗 Copier le lien de cette fiche</button></div></div></div></div>`;
}

/* =====================================================================
   CALCULETTES
   ===================================================================== */
let gemCoin = 0;
async function loadGemValue() { try { await loadBZ(); const c = BZ.get("BOOSTER_COOKIE"); if (c) gemCoin = c.buy / 325 } catch (e) { } }
function calcTax() {
  const p = parseCoins($("ca-price").value), mkt = $("ca-mkt").value; if (!(p > 0)) { $("ca-out").innerHTML = "Entre un prix, ex. 12m."; return }
  if (mkt === "bz") $("ca-out").innerHTML = `Taxe du Bazar ${String(TAX).replace(".", ",")} % : −${coins(p * TAX / 100)}<br>Tu touches <b>${coins(bzNet(p))}</b>`;
  else { const f = ahFees(p); $("ca-out").innerHTML = `Mise en vente ${f.listRate * 100} % : −${coins(f.list)}${f.claim ? `<br>Taxe de retrait 1 % : −${coins(f.claim)}` : ""}<br>Tu touches <b>${coins(f.net)}</b><br><small>Avec le maire Derpy, la taxe de retrait augmente.</small>` }
}
function calcGems() { const n = +$("ge-n").value || 0; $("ge-out").innerHTML = gemCoin ? `1 gemme ≈ <b>${coins(gemCoin)}</b> coins (Booster Cookie à ${coins(gemCoin * 325)})<br>${fmt(n)} gemmes ≈ <b>${coins(n * gemCoin)}</b> coins` : "Prix du Booster Cookie indisponible."; $("ge-fs").innerHTML = gemCoin && fireSales.length ? fireSales.map(f => `<li><span class="grow"><b>🔥 ${esc(itemName(f.item_id))}</b><small>Fire Sale · ${fmt(f.price)} gemmes</small></span><b class="price">≈ ${coins(f.price * gemCoin)}</b></li>`).join("") : "" }
function calcDates() {
  const r = new Date($("dt-real").value); $("dt-sb").innerHTML = isNaN(r) ? "" : `Date SkyBlock : <b>${esc(sbLabel(sbTime(+r)))}</b>`;
  const m = +$("dt-m").value, d = Math.min(31, Math.max(1, +$("dt-d").value || 1)), now = Date.now(); let y = sbTime(now).year, t = sbAt(y, m, d); if (t + DAY < now) t = sbAt(y + 1, m, d);
  $("dt-real-out").innerHTML = `Prochain ${MONTHS[m]} ${ord(d)} : <b>${esc(realDate(t))}</b><br><small>dans ${dur(t - now)}</small>`;
}
async function initCalc() {
  $("dt-m").innerHTML = MONTHS.map((m, i) => `<option value="${i}">${m}</option>`).join("");
  const n = new Date(); n.setMinutes(n.getMinutes() - n.getTimezoneOffset()); $("dt-real").value = n.toISOString().slice(0, 16);
  calcTax(); calcDates(); await Promise.allSettled([loadGemValue(), loadItems(), fireSales.length ? null : getJSON("https://api.hypixel.net/v2/skyblock/firesales").then(j => fireSales = (j.sales || []).filter(x => x.end > Date.now()))]); calcGems();
}
$("ca-price").oninput = calcTax; $("ca-mkt").onchange = calcTax; $("ge-n").oninput = calcGems; $("dt-real").oninput = calcDates; $("dt-m").onchange = calcDates; $("dt-d").oninput = calcDates;

/* =====================================================================
   SORTIES DE GROUPE (cartes, rôles, niveaux, gestion par l'organisateur)
   ===================================================================== */
const ACTS = { dungeons: ["💀", "Dungeons"], kuudra: ["🔥", "Kuudra"], slayers: ["⚔️", "Slayers"], diana: ["🏺", "Diana"], mining: ["⛏️", "Mining"], fishing: ["🎣", "Pêche"], autre: ["🎲", "Autre"] };
const ROLES = { dungeons: ["Healer", "Mage", "Berserk", "Archer", "Tank"], kuudra: ["DPS", "Support", "Ballista"], slayers: ["Carry", "Se fait carry"], diana: [], mining: [], fishing: [], autre: [] };
const MAX_OUT = 5;
let outings = [], outFocus = new URLSearchParams(location.search).get("s"), outEdit = null, outJoin = null;
const P = v => typeof v === "string" ? { p: v } : (v || {});
$("o-act").innerHTML = Object.entries(ACTS).map(([k, [i, l]]) => `<option value="${k}">${i} ${l}</option>`).join("");
$("o-slots").innerHTML = [2, 3, 4, 5, 6, 8, 10, 20].map(n => `<option ${n === 5 ? "selected" : ""}>${n}</option>`).join("");
const meFields = (act, pre = "o", v = {}) => `${ROLES[act]?.length ? `<div class="field"><label for="${pre}-role">Ton rôle</label><select id="${pre}-role"><option value="">Peu importe</option>${ROLES[act].map(r => `<option ${v.role === r ? "selected" : ""}>${r}</option>`).join("")}</select></div>` : ""}<div class="field"><label for="${pre}-mylvl">Ton niveau SkyBlock</label><input type="number" id="${pre}-mylvl" min="0" max="600" value="${v.lvl ?? (store("rng.mylvl") ?? "")}"></div>${act === "dungeons" ? `<div class="field"><label for="${pre}-mycata">Ton Catacombs</label><input type="number" id="${pre}-mycata" min="0" max="60" value="${v.cata ?? (store("rng.mycata") ?? "")}"></div>` : ""}`;
function syncForm() { const a = $("o-act").value; $("o-cata-f").hidden = a !== "dungeons"; $("o-me").innerHTML = meFields(a, "o") }
$("o-act").onchange = syncForm; syncForm();
function readMe(pre, act) { const v = { p: session.user.pseudo }; const r = $(pre + "-role")?.value; if (r) v.role = r; const l = $(pre + "-mylvl")?.value; if (l !== "" && l != null) { v.lvl = Math.max(0, Math.min(600, Math.round(+l))); store("rng.mylvl", v.lvl) } const c = $(pre + "-mycata")?.value; if (act === "dungeons" && c !== "" && c != null) { v.cata = Math.max(0, Math.min(60, Math.round(+c))); store("rng.mycata", v.cata) } return v }
function meetsReq(o, v) { const r = o.req || {}; if (r.lvl && !(v.lvl >= r.lvl)) return `Il faut le niveau ${r.lvl} (tu as ${v.lvl ?? "?"}).`; if (r.cata && !(v.cata >= r.cata)) return `Il faut Catacombs ${r.cata} (tu as ${v.cata ?? "?"}).`; return "" }
let outLoaded = false, outListening = false;
function listenOutings() { if (outListening) return; outListening = true; onSnapshot(query(collection(fb.db, "outings"), where("at", ">=", Timestamp.fromMillis(Date.now() - 3 * 3600000))), s => { outLoaded = true; outings = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ts(a.at) - ts(b.at)); renderOutings(); renderHome() }, e => { console.error(e); $("outs").innerHTML = `<div class="empty">Impossible de charger les sorties.</div>` }) }
const myUpcoming = () => outings.filter(o => o.by === session.me?.uid && ts(o.at) > Date.now());
function relDay(d) { const t = new Date(), x = new Date(d); const k = Math.round((new Date(x.toDateString()) - new Date(t.toDateString())) / 864e5); const hm = x.toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit" }); return k === 0 ? `Aujourd'hui ${hm}` : k === 1 ? `Demain ${hm}` : x.toLocaleString("fr-CH", { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }
function renderOutings() {
  if ($("v-sorties").hidden && !outFocus) return;
  const me = session.me?.uid;
  if (session.user) { const n = myUpcoming().length; $("o-quota").textContent = `${n} / ${MAX_OUT} sorties proposées. Tu peux en rejoindre autant que tu veux.`; $("o-quota2").textContent = `${n}/${MAX_OUT} proposées`; $("o-save").disabled = n >= MAX_OUT }
  if (outLoaded && !outings.length && !$("out-new").dataset.auto) { $("out-new").open = true; $("out-new").dataset.auto = "1" }
  if (!outings.length) { $("outs").innerHTML = `<div class="empty">Aucune sortie prévue. Lance la première !</div>`; return }
  if (document.activeElement?.closest(".gc-form")) return; // ne pas effacer un formulaire en cours
  $("outs").innerHTML = outings.map(o => {
    const [icon, label] = ACTS[o.activity] || ACTS.autre, at = ts(o.at), ps = Object.entries(o.players || {}).map(([uid, v]) => ({ uid, ...P(v) })), mine = me && o.by === me, inIt = me && o.players?.[me], full = ps.length >= o.slots, started = at < Date.now(), r = o.req || {};
    const slot = p => { const bad = meetsReq(o, p); return `<div class="slot ${bad && p.uid !== o.by ? "warn" : ""}"><img src="${head(p.p, 36)}" alt=""><div><b>${esc(p.p)}${p.uid === o.by ? " 👑" : ""}</b><small class="role">${esc(p.role || "Peu importe")}</small> <small class="lv">${p.lvl != null ? "niv. " + p.lvl : ""}${p.cata != null ? " · cata " + p.cata : ""}${bad && p.uid !== o.by ? " ⚠️" : ""}</small></div>${mine && p.uid !== o.by ? `<button class="kick" type="button" data-kick="${o.id}|${p.uid}" title="Retirer ${esc(p.p)}" aria-label="Retirer ${esc(p.p)}">✕</button>` : "<span></span>"}</div>` };
    const want = (ROLES[o.activity] || []).filter(x => !ps.some(p => p.role === x));
    return `<article class="gc ${esc(o.activity)} ${outFocus === o.id ? "focus" : ""}" id="o-${o.id}">
      <div class="gc-top"><span class="ico">${icon}</span><div><b>${esc(label)}${o.detail ? " · " + esc(o.detail) : ""}</b><small>Organisée par ${esc(o.byPseudo)}</small></div><div class="gc-time"><b>${esc(relDay(at))}</b><small>${started ? "en cours" : "dans " + dur(at - Date.now())}</small></div></div>
      <div class="reqs"><span class="req ${full ? "" : "ok"}">${ps.length}/${o.slots} places</span>${r.lvl ? `<span class="req">Niveau ${r.lvl}+</span>` : ""}${r.cata ? `<span class="req">Catacombs ${r.cata}+</span>` : ""}${want.length && !full ? `<span class="req ok">Cherche : ${esc(want.join(", "))}</span>` : ""}</div>
      ${o.note ? `<p class="gc-note">${esc(o.note)}</p>` : ""}
      <div class="slots">${ps.map(slot).join("")}${Array.from({ length: Math.max(0, o.slots - ps.length) }, () => `<div class="slot free">Place libre</div>`).join("")}</div>
      <div class="gc-acts">${!session.user ? `<button class="btn small go" type="button" data-login>Se connecter pour réserver</button>` : inIt ? (mine ? "" : `<button class="btn small" type="button" data-leave="${o.id}">Je ne viens plus</button>`) : full ? `<span class="pill refused">Complet</span>` : `<button class="btn small go" type="button" data-join="${o.id}">✋ Réserver ma place</button>`}
        <button class="bell" type="button" data-orem="${o.id}" aria-pressed="${!!REM["o:" + o.id]}" title="Me prévenir 10 minutes avant" aria-label="Me prévenir 10 minutes avant">🔔</button>
        <button class="btn small ghost" type="button" data-card="${o.id}">🖼️ Carte</button><button class="btn small ghost" type="button" data-share="${o.id}">Copier pour Discord</button><button class="btn small ghost" type="button" data-ics="${o.id}">📆</button>
        ${mine ? `<button class="btn small ghost" type="button" data-edit="${o.id}">✏️ Modifier</button>` : ""}${me && (mine || session.isOfficer) ? `<button class="btn small ghost" type="button" data-del="${o.id}">Supprimer</button>` : ""}</div>
      ${outJoin === o.id ? `<form class="gc-form" data-joinform="${o.id}"><b>Réserver ta place</b><div class="grid2">${meFields(o.activity, "j")}</div><div class="cta"><button class="btn small go" type="submit">Confirmer</button><button class="btn small ghost" type="button" data-cancel>Annuler</button></div><p class="err" id="j-err"></p></form>` : ""}
      ${outEdit === o.id ? `<form class="gc-form" data-editform="${o.id}"><b>Modifier la sortie</b><div class="grid2"><div class="field"><label for="e-detail">Précision</label><input type="text" id="e-detail" maxlength="40" value="${esc(o.detail || "")}"></div><div class="field"><label for="e-at">Date et heure</label><input type="datetime-local" id="e-at" value="${localInput(at)}"></div><div class="field"><label for="e-slots">Places</label><input type="number" id="e-slots" min="${Math.max(2, ps.length)}" max="20" value="${o.slots}"></div><div class="field"><label for="e-lvl">Niveau minimum</label><input type="number" id="e-lvl" min="0" max="600" value="${r.lvl || ""}"></div>${o.activity === "dungeons" ? `<div class="field"><label for="e-cata">Catacombs minimum</label><input type="number" id="e-cata" min="0" max="60" value="${r.cata || ""}"></div>` : ""}</div><div class="field"><label for="e-note">Note</label><input type="text" id="e-note" maxlength="200" value="${esc(o.note || "")}"></div><div class="cta"><button class="btn small go" type="submit">Enregistrer</button><button class="btn small ghost" type="button" data-cancel>Annuler</button></div><p class="err" id="e-err"></p></form>` : ""}
    </article>`;
  }).join("");
  if (outFocus) { const el = $("o-" + outFocus); if (el) { el.scrollIntoView({ block: "center" }); outFocus = null } }
}
const localInput = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16) };
function shareText(o) { const [icon, label] = ACTS[o.activity] || ACTS.autre, n = Object.keys(o.players || {}).length, r = o.req || {}; return `${icon} **${label}${o.detail ? " " + o.detail : ""}** · ${relDay(ts(o.at))}\n${n}/${o.slots} places${r.lvl ? ` · niveau ${r.lvl}+` : ""}${r.cata ? ` · cata ${r.cata}+` : ""}${o.note ? `\n> ${o.note}` : ""}\nRéserve ta place : ${SITE}membres.html?s=${o.id}#sorties` }
$("outs").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.cancel != null) { outJoin = outEdit = null; renderOutings(); return }
  const id = (b.dataset.join || b.dataset.leave || b.dataset.share || b.dataset.ics || b.dataset.del || b.dataset.edit || b.dataset.card || b.dataset.orem || (b.dataset.kick || "").split("|")[0]); const o = outings.find(x => x.id === id); if (!o) return;
  const me = session.me?.uid, [, label] = ACTS[o.activity] || ACTS.autre, at = ts(o.at);
  try {
    if (b.dataset.join) { outJoin = id; outEdit = null; renderOutings(); setTimeout(() => document.querySelector(`[data-joinform="${id}"] select,[data-joinform="${id}"] input`)?.focus(), 0) }
    if (b.dataset.edit) { outEdit = id; outJoin = null; renderOutings() }
    if (b.dataset.leave) { b.disabled = true; await updateDoc(doc(fb.db, "outings", id), { ["players." + me]: deleteField() }); toast("Place libérée") }
    if (b.dataset.kick) { const uid = b.dataset.kick.split("|")[1], who = P(o.players[uid]).p; if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Sûr ?"; return } await updateDoc(doc(fb.db, "outings", id), { ["players." + uid]: deleteField() }); toast(`${who} retiré de la sortie`) }
    if (b.dataset.del) { if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Sûr ?"; return } await deleteDoc(doc(fb.db, "outings", id)); toast("Sortie supprimée") }
    if (b.dataset.share) copy(shareText(o));
    if (b.dataset.orem) { await toggleRem("o:" + id, +at, `${label}${o.detail ? " " + o.detail : ""} dans 10 min`, `Sortie organisée par ${o.byPseudo}`, 10); renderOutings() }
    if (b.dataset.card) drawGroupCard(o);
    if (b.dataset.ics) { const f = d => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, ""); const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//404RNG//FR\r\nBEGIN:VEVENT\r\nUID:${id}@404rng\r\nDTSTAMP:${f(new Date())}\r\nDTSTART:${f(at)}\r\nDTEND:${f(new Date(+at + 3600000))}\r\nSUMMARY:404 RNG · ${label}${o.detail ? " " + o.detail : ""}\r\nDESCRIPTION:${(o.note || "").replace(/[,;\\\n]/g, " ")}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`; const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" })); a.download = `sortie-${o.activity}.ics`; a.click() }
  } catch (x) { console.error(x); toast("Action refusée", true); b.disabled = false }
});
$("outs").addEventListener("submit", async e => {
  e.preventDefault(); const f = e.target;
  if (f.dataset.joinform) {
    const o = outings.find(x => x.id === f.dataset.joinform); if (!o) return; const v = readMe("j", o.activity); const bad = meetsReq(o, v); if (bad) return $("j-err").textContent = bad;
    if (Object.keys(o.players || {}).length >= o.slots) return $("j-err").textContent = "C'est complet.";
    try { await updateDoc(doc(fb.db, "outings", o.id), { ["players." + session.me.uid]: v }); outJoin = null; toast("Place réservée !") } catch (x) { console.error(x); $("j-err").textContent = "Réservation refusée." }
  }
  if (f.dataset.editform) {
    const o = outings.find(x => x.id === f.dataset.editform); if (!o) return; const at = new Date($("e-at").value), slots = Math.round(+$("e-slots").value), n = Object.keys(o.players || {}).length;
    if (isNaN(at)) return $("e-err").textContent = "Date invalide.";
    if (!(slots >= Math.max(2, n) && slots <= 20)) return $("e-err").textContent = `Entre ${Math.max(2, n)} et 20 places.`;
    const req = {}; const l = +$("e-lvl").value, c = +($("e-cata")?.value || 0); if (l > 0) req.lvl = Math.min(600, Math.round(l)); if (c > 0) req.cata = Math.min(60, Math.round(c));
    try { await updateDoc(doc(fb.db, "outings", o.id), { detail: $("e-detail").value.trim(), note: $("e-note").value.trim(), at: Timestamp.fromDate(at), slots, req }); outEdit = null; toast("Sortie modifiée") } catch (x) { console.error(x); $("e-err").textContent = "Modification refusée." }
  }
});
function defaultTime() { const d = new Date(Date.now() + 3600000); d.setMinutes(0, 0, 0); return localInput(d) }
$("o-at").value = defaultTime();
$("out-form").addEventListener("submit", async e => {
  e.preventDefault(); const err = $("o-err"); err.textContent = "";
  const at = new Date($("o-at").value); if (isNaN(at) || at < Date.now() + 60000) return err.textContent = "Choisis une date dans le futur.";
  if (at > Date.now() + 29 * 864e5) return err.textContent = "Maximum 4 semaines à l'avance.";
  const act = $("o-act").value, me = session.me.uid, busy = new Set(myUpcoming().map(o => o.id)), slot = [1, 2, 3, 4, 5].map(n => `${me}_${n}`).find(id => !busy.has(id));
  if (!slot) return err.textContent = `Tu as déjà ${MAX_OUT} sorties prévues. Attends qu'une soit passée ou supprimes-en une.`;
  const req = {}; const l = +$("o-lvl").value, c = +$("o-cata").value; if (l > 0) req.lvl = Math.min(600, Math.round(l)); if (act === "dungeons" && c > 0) req.cata = Math.min(60, Math.round(c));
  const mine = readMe("o", act);
  $("o-save").disabled = true;
  try { await setDoc(doc(fb.db, "outings", slot), { by: me, byPseudo: session.user.pseudo, activity: act, detail: $("o-detail").value.trim(), note: $("o-note").value.trim(), at: Timestamp.fromDate(at), slots: +$("o-slots").value, req, players: { [me]: mine }, created: serverTimestamp() }); toast("Sortie publiée !"); $("o-detail").value = ""; $("o-note").value = ""; outFocus = slot }
  catch (x) { console.error(x); err.textContent = "Publication refusée." }
  finally { $("o-save").disabled = myUpcoming().length >= MAX_OUT }
});

/* ---------- Carte image d'une sortie (à poster sur Discord) ---------- */
const loadImg = (src, cors) => new Promise(res => { const i = new Image(); if (cors) i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => res(null); i.src = src });
const THEME = { dungeons: ["#3b2a5c", "#120a24"], kuudra: ["#7a2410", "#2a0a05"], slayers: ["#5c1a1a", "#200808"], diana: ["#5c4a10", "#221a04"], mining: ["#1f4a5c", "#08202a"], fishing: ["#10425c", "#041a28"], autre: ["#2f4a2a", "#0e1e0b"] };
async function drawGroupCard(o) {
  const c = document.createElement("canvas"); c.width = 1200; c.height = 630; const x = c.getContext("2d");
  try { await document.fonts.load('700 60px "Pixelify Sans"') } catch (e) { }
  const [c1, c2] = THEME[o.activity] || THEME.autre, [icon, label] = ACTS[o.activity] || ACTS.autre, ps = Object.values(o.players || {}).map(P), r = o.req || {};
  const g = x.createLinearGradient(0, 0, 1200, 630); g.addColorStop(0, c1); g.addColorStop(1, c2); x.fillStyle = g; x.fillRect(0, 0, 1200, 630);
  for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${Math.random() < .5 ? "0,0,0" : "255,255,255"},${Math.random() * .08})`; x.fillRect(Math.floor(Math.random() * 150) * 8, Math.floor(Math.random() * 79) * 8, 8, 8) }
  x.strokeStyle = "#000"; x.lineWidth = 12; x.strokeRect(6, 6, 1188, 618);
  const T = (s, X, Y, size, col, max) => { x.font = `700 ${size}px "Pixelify Sans",monospace`; x.fillStyle = "#000"; x.fillText(s, X + 4, Y + 4, max); x.fillStyle = col; x.fillText(s, X, Y, max) };
  x.font = "90px serif"; x.fillText(icon, 50, 135);
  T(`${label}${o.detail ? " · " + o.detail : ""}`, 170, 115, 70, "#ffffff", 980);
  T(relDay(ts(o.at)), 172, 180, 40, "#ffd23f", 980);
  const tags = [`${ps.length}/${o.slots} places`, r.lvl ? `Niveau ${r.lvl}+` : "", r.cata ? `Catacombs ${r.cata}+` : ""].filter(Boolean);
  let tx = 52; x.font = '700 26px "JetBrains Mono",monospace'; tags.forEach(t => { const w = x.measureText(t).width + 28; x.fillStyle = "#000"; x.fillRect(tx, 220, w, 44); x.fillStyle = "#ffd23f"; x.fillText(t, tx + 14, 251); tx += w + 12 });
  const heads = await Promise.all(ps.map(p => loadImg(`https://mc-heads.net/avatar/${encodeURIComponent(p.p)}/64`, true)));
  const cols = Math.min(5, Math.max(o.slots, 1)), w = (1096 - (cols - 1) * 12) / cols;
  for (let i = 0; i < Math.min(o.slots, 10); i++) {
    const col = i % cols, row = Math.floor(i / cols), X = 52 + col * (w + 12), Y = 292 + row * 118, p = ps[i];
    x.fillStyle = p ? "rgba(0,0,0,.7)" : "rgba(0,0,0,.3)"; x.fillRect(X, Y, w, 104); x.strokeStyle = p ? "#000" : "rgba(255,255,255,.35)"; x.lineWidth = 3; x.setLineDash(p ? [] : [10, 8]); x.strokeRect(X, Y, w, 104); x.setLineDash([]);
    if (p) { if (heads[i]) { x.imageSmoothingEnabled = false; x.drawImage(heads[i], X + 16, Y + 20, 64, 64); x.imageSmoothingEnabled = true } x.font = '700 26px "Pixelify Sans",monospace'; x.fillStyle = "#fff"; x.fillText(p.p, X + 92, Y + 46, w - 104); x.font = '600 20px "JetBrains Mono",monospace'; x.fillStyle = "#ffff55"; x.fillText(p.role || "Peu importe", X + 92, Y + 78, w - 104) }
    else { x.font = '700 24px "Pixelify Sans",monospace'; x.fillStyle = "rgba(255,255,255,.6)"; x.textAlign = "center"; x.fillText("Place libre", X + w / 2, Y + 60); x.textAlign = "left" }
  }
  x.font = '600 24px "JetBrains Mono",monospace'; x.fillStyle = "#ddd"; x.fillText(`404 RNG not found · réserve ta place sur le site de la guilde`, 52, 596, 1100);
  try { c.toBlob(b => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `sortie-${o.activity}-${o.id}.png`; a.click(); toast("Carte téléchargée : poste-la sur Discord avec le message copié") }, "image/png"); copy(shareText(o)) } catch (e) { toast("Téléchargement impossible sur cet appareil", true) }
}

/* =====================================================================
   GUIDES ET CHECKLISTS (écrits par les officiers)
   ===================================================================== */
let guides = [], gOpen = null, gEdit = null;
function listenGuides() { onSnapshot(query(collection(fb.db, "guides"), limit(100)), s => { guides = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || String(a.title).localeCompare(b.title)); renderGuides() }, e => { console.error(e); $("guides").innerHTML = `<div class="empty">Impossible de charger les guides.</div>` }) }
const gDone = id => new Set(store("rng.guide." + id) || []);
function renderGuides() {
  if (document.activeElement?.closest("#g-form")) return;
  const off = session.isOfficer;
  if (gEdit) { const g = guides.find(x => x.id === gEdit) || { title: "", icon: "📘", desc: "", steps: [] }; $("guides").innerHTML = `<form class="card" id="g-form"><h3>${gEdit === "new" ? "Nouveau guide" : "Modifier le guide"}</h3><div class="grid2"><div class="field"><label for="g-title">Titre</label><input type="text" id="g-title" maxlength="80" value="${esc(g.title)}"></div><div class="field"><label for="g-icon">Emoji</label><input type="text" id="g-icon" maxlength="4" value="${esc(g.icon || "📘")}"></div></div><div class="field"><label for="g-desc">Description courte</label><input type="text" id="g-desc" maxlength="200" value="${esc(g.desc || "")}"></div><div class="field"><label for="g-steps">Étapes : une par ligne. Pour ajouter un détail : « Titre | détail »</label><textarea id="g-steps" style="min-height:220px" maxlength="12000">${esc((g.steps || []).map(s => s.d ? `${s.t} | ${s.d}` : s.t).join("\n"))}</textarea></div><div class="cta"><button class="btn go" type="submit">Enregistrer</button><button class="btn ghost" type="button" id="g-cancel">Annuler</button>${gEdit !== "new" ? `<button class="btn red small" type="button" id="g-del">Supprimer le guide</button>` : ""}</div><p class="err" id="g-err"></p></form>`; return }
  if (gOpen) {
    const g = guides.find(x => x.id === gOpen); if (!g) { gOpen = null; return renderGuides() } const d = gDone(g.id), n = (g.steps || []).length, k = (g.steps || []).filter((_, i) => d.has(i)).length;
    $("guides").innerHTML = `<div class="card guide"><div class="cta"><button class="btn small ghost" type="button" id="g-back">← Tous les guides</button>${off ? `<button class="btn small ghost" type="button" data-gedit="${g.id}">✏️ Modifier</button>` : ""}</div><h2>${esc(g.icon || "📘")} ${esc(g.title)}</h2>${g.desc ? `<p>${esc(g.desc)}</p>` : ""}<div class="pbar"><i style="width:${n ? k / n * 100 : 0}%"></i></div><p class="small muted">${k} / ${n} étapes faites</p><ul class="g-steps">${(g.steps || []).map((s, i) => `<li class="${d.has(i) ? "done" : ""}"><input type="checkbox" data-gstep="${i}" ${d.has(i) ? "checked" : ""} aria-label="${esc(s.t)}"><div><b>${esc(s.t)}</b>${s.d ? `<p>${esc(s.d)}</p>` : ""}</div></li>`).join("")}</ul><div class="cta"><button class="btn small ghost" type="button" id="g-reset">Tout décocher</button></div></div>`; return
  }
  $("guides").innerHTML = (off ? `<div class="cta" style="margin-bottom:12px"><button class="btn go small" type="button" data-gedit="new">➕ Nouveau guide</button></div>` : "") + (guides.length ? `<div class="g-list">${guides.map(g => { const d = gDone(g.id), n = (g.steps || []).length, k = (g.steps || []).filter((_, i) => d.has(i)).length; return `<button type="button" class="g-card" data-gopen="${g.id}"><b>${esc(g.icon || "📘")} ${esc(g.title)}</b><small>${esc(g.desc || "")}</small><div class="pbar"><i style="width:${n ? k / n * 100 : 0}%"></i></div><small>${k} / ${n} étapes</small></button>` }).join("")}</div>` : `<div class="empty">Pas encore de guide. ${off ? "Crée le premier avec le bouton au-dessus." : "Les officiers peuvent en écrire depuis cette page."}</div>`);
}
$("guides").addEventListener("click", async e => {
  const b = e.target.closest("button,input"); if (!b) return;
  if (b.dataset.gopen) { gOpen = b.dataset.gopen; renderGuides() }
  if (b.id === "g-back") { gOpen = null; renderGuides() }
  if (b.dataset.gedit) { gEdit = b.dataset.gedit; renderGuides() }
  if (b.id === "g-cancel") { gEdit = null; renderGuides() }
  if (b.dataset.gstep != null) { const d = gDone(gOpen), i = +b.dataset.gstep; b.checked ? d.add(i) : d.delete(i); store("rng.guide." + gOpen, [...d]); renderGuides() }
  if (b.id === "g-reset") { store("rng.guide." + gOpen, []); renderGuides() }
  if (b.id === "g-del") { if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Sûr ? Re-clique"; return } try { await deleteDoc(doc(fb.db, "guides", gEdit)); gEdit = gOpen = null; toast("Guide supprimé") } catch (x) { toast("Action refusée", true) } }
});
$("guides").addEventListener("submit", async e => {
  e.preventDefault(); if (e.target.id !== "g-form") return;
  const title = $("g-title").value.trim(), steps = $("g-steps").value.split("\n").map(l => l.trim()).filter(Boolean).slice(0, 80).map(l => { const [t, ...d] = l.split("|"); const o = { t: t.trim().slice(0, 150) }; const dd = d.join("|").trim(); if (dd) o.d = dd.slice(0, 400); return o });
  if (title.length < 2) return $("g-err").textContent = "Donne un titre au guide."; if (!steps.length) return $("g-err").textContent = "Ajoute au moins une étape.";
  const id = gEdit === "new" ? title.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + "-" + Date.now().toString(36) : gEdit;
  try { await setDoc(doc(fb.db, "guides", id), { title: title.slice(0, 80), icon: $("g-icon").value.trim().slice(0, 4) || "📘", desc: $("g-desc").value.trim().slice(0, 200), steps, updated: serverTimestamp(), by: session.user?.pseudo || "" }); gEdit = null; gOpen = id; document.activeElement?.blur(); toast("Guide enregistré"); renderGuides() } catch (x) { console.error(x); $("g-err").textContent = "Enregistrement refusé." }
});

/* =====================================================================
   INVITER UN AMI
   ===================================================================== */
let myInvites = [], cardKey = "", unsubInv = null;
const STEPS = { new: "Envoyée", seen: "Vue", interview: "Entretien", accepted: "Acceptée", refused: "Refusée", withdrawn: "Retirée" };
const myLink = () => `${SITE}?ref=${encodeURIComponent(session.user.pseudo)}`;
const gate = what => !session.me ? `<div class="card gate"><h3>Connecte-toi</h3><p>${what} Utilise le même compte Google que sur la page Défis.</p><div><button class="btn go" type="button" data-login>Se connecter avec Google</button></div></div>` : !session.user ? `<div class="card gate"><h3>Crée d'abord ton profil</h3><p>Choisis ton pseudo Minecraft sur la page Défis, puis reviens ici.</p><div><a class="btn go" href="defis.html#pass">Aller sur les Défis</a></div></div>` : "";
function renderGates() { $("out-gate").innerHTML = gate("Pour proposer ou réserver une sortie."); $("out-form").hidden = !session.user; $("iv-gate").innerHTML = gate("Pour obtenir ton lien d'invitation."); $("iv-in").hidden = !session.user }
function renderTop() { const rec = users.filter(u => u.recruits > 0).sort((a, b) => b.recruits - a.recruits).slice(0, 10); $("iv-top").innerHTML = rec.length ? rec.map((u, i) => `<li><span class="rank">${i + 1}</span><img src="${head(u.uuid || u.pseudo, 30)}" alt=""><span class="grow">${nameHtml(u)}</span><b>${u.recruits} 🎟️</b></li>`).join("") : `<li class="muted">Personne n'a encore recruté. La première place est à prendre !</li>` }
function renderInviter() {
  if (!session.user) return; const u = session.user;
  $("iv-link").value = myLink();
  $("iv-msg").textContent = `Hey ! Je joue dans la guilde **404 RNG not found** sur Hypixel SkyBlock 🌳\nDéfis du jour, sorties de groupe et entraide. Viens avec nous :\n${myLink()}`;
  $("iv-share").hidden = !navigator.share;
  $("iv-sent").textContent = myInvites.length; $("iv-wait").textContent = myInvites.filter(a => ["new", "seen", "interview"].includes(a.status)).length; $("iv-ok").textContent = u.recruits || 0;
  $("iv-list").innerHTML = myInvites.length ? myInvites.map(a => `<li><img src="${head(a.uuid || a.pseudo, 30)}" alt=""><span class="grow"><b>${esc(a.pseudo)}</b> <small class="muted">${esc(ago(a.created))}</small></span><span class="pill ${esc(a.status)}">${esc(STEPS[a.status] || a.status)}</span></li>`).join("") : `<li class="muted">Personne n'a encore postulé avec ton lien.</li>`;
  drawInviteCard();
}
$("iv-copymsg").onclick = () => copy($("iv-msg").textContent);
$("iv-share").onclick = () => navigator.share({ title: "404 RNG not found", text: "Rejoins ma guilde SkyBlock !", url: myLink() }).catch(() => { });
async function drawInviteCard() {
  const u = session.user; const key = u.pseudo + "|" + (u.ok || 0) + "|" + (u.title || ""); if (key === cardKey) return; cardKey = key;
  const c = $("iv-canvas"), x = c.getContext("2d");
  try { await document.fonts.load('700 60px "Pixelify Sans"') } catch (e) { }
  const [isl, hd] = await Promise.all([loadImg("guilde.jpg"), loadImg(`https://mc-heads.net/avatar/${encodeURIComponent(u.uuid || u.pseudo)}/160`, true)]);
  const g = x.createLinearGradient(0, 0, 0, 630); g.addColorStop(0, "#2f7fe6"); g.addColorStop(1, "#9fd2ff"); x.fillStyle = g; x.fillRect(0, 0, 1200, 630);
  if (isl) { x.save(); x.beginPath(); x.arc(900, 315, 300, 0, Math.PI * 2); x.clip(); x.drawImage(isl, 600, 15, 600, 600); x.restore(); const f = x.createRadialGradient(900, 315, 200, 900, 315, 305); f.addColorStop(0, "rgba(90,166,245,0)"); f.addColorStop(1, "rgba(90,166,245,1)"); x.fillStyle = f; x.beginPath(); x.arc(900, 315, 306, 0, Math.PI * 2); x.fill() }
  const T = (s, X, Y, size, col) => { x.font = `700 ${size}px "Pixelify Sans",monospace`; x.fillStyle = "#1b3f7a"; x.fillText(s, X + 5, Y + 5); x.fillStyle = col; x.fillText(s, X, Y) };
  x.fillStyle = "rgba(16,0,16,.85)"; x.fillRect(60, 60, 520, 150); x.strokeStyle = "#2c0a5c"; x.lineWidth = 6; x.strokeRect(63, 63, 514, 144);
  if (hd) { x.imageSmoothingEnabled = false; x.drawImage(hd, 80, 75, 120, 120); x.imageSmoothingEnabled = true }
  x.font = '700 46px "Pixelify Sans",monospace'; x.fillStyle = "#ffd23f"; x.fillText(u.pseudo, 220, 130, 340);
  x.font = '500 26px "JetBrains Mono",monospace'; x.fillStyle = "#c9c9dc"; x.fillText("t'invite dans sa guilde", 220, 172, 340);
  T("404 RNG", 60, 330, 110, "#ffd23f"); T("not found", 60, 420, 72, "#ffffff");
  x.font = '700 30px "Pixelify Sans",monospace'; x.fillStyle = "#10204a"; x.fillText(`${u.title || grades[palier(u.ok)] || "Membre"} · ${fmt(u.ok)} défis réussis`, 64, 485, 520);
  x.fillStyle = "#3f8f2c"; x.fillRect(60, 520, 460, 70); x.fillStyle = "rgba(0,0,0,.3)"; x.fillRect(60, 582, 460, 8);
  x.font = '700 34px "Pixelify Sans",monospace'; x.fillStyle = "#fff"; x.fillText("Postule avec mon lien !", 84, 566, 420);
}
$("iv-dl").onclick = () => { try { $("iv-canvas").toBlob(b => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `invitation-404rng-${session.user.pseudo}.png`; a.click() }, "image/png") } catch (e) { toast("Téléchargement impossible sur cet appareil", true) } };

/* =====================================================================
   DÉMARRAGE
   ===================================================================== */
onSession(s => {
  if (unsubInv) { unsubInv(); unsubInv = null } myInvites = []; cardKey = "";
  if (s.me) unsubInv = onSnapshot(query(collection(fb.db, "applications"), where("refUid", "==", s.me.uid)), q => { myInvites = q.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (ts(b.created) || 0) - (ts(a.created) || 0)); renderInviter() }, console.error);
  renderGates(); renderInviter(); renderOutings(); renderGuides();
  $("hello-t").textContent = s.user ? `Salut ${s.user.pseudo} ! Que veux-tu faire ?` : "Salut ! Que veux-tu faire ?";
});
if (outFocus && !location.hash) location.hash = "sorties";
route(); tickClock(); loadJacob();
setInterval(() => { tickClock(); renderEvents(); renderHome() }, 1000);
setInterval(() => { if (!$("v-sorties").hidden) renderOutings() }, 30000);
setInterval(loadJacob, 30 * 60000);
