// Rappels Discord automatiques de la guilde 404 RNG not found.
// Lancé toutes les 10 minutes par GitHub Actions (voir .github/workflows/rappels.yml).
// Il lit les réglages choisis par le staff sur le site (settings/rappels), puis annonce :
//  - les sorties de groupe qui commencent bientôt,
//  - les concours de Jacob qui contiennent une culture suivie par la guilde,
//  - les grands events SkyBlock (Spooky, Jerry, Zoo, New Year…) et les nouvelles Fire Sales.
// Rien n'est envoyé deux fois : les rappels déjà partis sont gardés dans state.json (cache GitHub).
import { readFile, writeFile } from "node:fs/promises";

const PROJECT = "rng-39747";
const API_KEY = "AIzaSyDvg4-se9FdPT_4U5wkwHpOVX-oECdFWHU";
const SITE = "https://maximegenoud.github.io/404rng/";
const WEBHOOK = process.env.DISCORD_WEBHOOK || "";
const STATE = new URL("./state.json", import.meta.url);
const UA = { "User-Agent": "404RNG-rappels/1.0 (+https://maximegenoud.github.io/404rng/)" };

const now = Date.now();
const MIN = 60000;
const DEFAULTS = { actif: true, minutes: 15, sorties: true, jacob: ["Melon", "Pumpkin"], events: true, firesales: true, role: "" };

/* ---------- Firestore (lecture publique, sans compte) ---------- */
const FS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
function val(v) {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return +v.integerValue;
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(val);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)]));
  return null;
}
async function getSettings() {
  const r = await fetch(`${FS}/settings/rappels?key=${API_KEY}`);
  if (r.status === 404) return { ...DEFAULTS };
  if (!r.ok) throw new Error("settings " + r.status);
  return { ...DEFAULTS, ...val({ mapValue: (await r.json()) }) };
}
async function upcomingOutings(until) {
  const body = { structuredQuery: { from: [{ collectionId: "outings" }], where: { fieldFilter: { field: { fieldPath: "at" }, op: "GREATER_THAN_OR_EQUAL", value: { timestampValue: new Date(now - 5 * MIN).toISOString() } } } } };
  const r = await fetch(`${FS}:runQuery?key=${API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error("outings " + r.status);
  return (await r.json()).filter(x => x.document).map(x => ({ id: x.document.name.split("/").pop(), ...val({ mapValue: x.document }) })).filter(o => o.at <= until);
}

/* ---------- Calendrier SkyBlock (mêmes calculs que la page Outils) ---------- */
const EPOCH = 1560275700000, YEAR = 446400000, MONTH = 37200000, DAY = 1200000;
const sbYear = t => Math.floor((t - EPOCH) / YEAR) + 1;
const sbAt = (y, m, d) => EPOCH + (y - 1) * YEAR + m * MONTH + (d - 1) * DAY;
const YEARLY = [
  ["🐰", "Hoppity's Hunt", [0, 1]], ["🦁", "Traveling Zoo", [3, 1]], ["🎃", "Spooky Festival", [7, 29]],
  ["🦁", "Traveling Zoo", [9, 1]], ["❄️", "Season of Jerry", [11, 24]], ["🎆", "New Year Celebration", [11, 29]],
];

/* ---------- Discord ---------- */
const ACTS = { dungeons: "💀 Dungeons", kuudra: "🔥 Kuudra", slayers: "⚔️ Slayers", diana: "🏺 Diana", mining: "⛏️ Mining", fishing: "🎣 Pêche", autre: "🎲 Sortie" };
const CROP = { Wheat: "🌾", Carrot: "🥕", Potato: "🥔", Pumpkin: "🎃", Melon: "🍉", Mushroom: "🍄", Cactus: "🌵", "Sugar Cane": "🎋", "Nether Wart": "🔴", "Cocoa Beans": "🫘", Sunflower: "🌻", Moonflower: "🌙", "Wild Rose": "🌹" };
const ts = t => `<t:${Math.floor(t / 1000)}:R>`;
const hhmm = t => `<t:${Math.floor(t / 1000)}:t>`;

async function main() {
  if (!WEBHOOK) { console.log("Pas de webhook : ajoute le secret DISCORD_WEBHOOK dans GitHub."); return; }
  let state = { sent: {} };
  try { state = JSON.parse(await readFile(STATE, "utf8")); } catch { }
  for (const [k, exp] of Object.entries(state.sent)) if (exp < now) delete state.sent[k];

  const cfg = await getSettings();
  if (cfg.actif === false) { console.log("Rappels désactivés par le staff."); return; }
  const lead = Math.max(5, Math.min(120, +cfg.minutes || 15)) * MIN;
  const until = now + lead + 10 * MIN; // marge : GitHub lance parfois les tâches en retard
  const embeds = [];
  const once = (id, keep, embed) => { if (state.sent[id]) return; state.sent[id] = now + keep; embeds.push(embed); };

  if (cfg.sorties) {
    try {
      for (const o of await upcomingOutings(until)) {
        const players = Object.values(o.players || {});
        once(`o:${o.id}:${o.at}`, 2 * 86400000, {
          title: `📢 ${ACTS[o.activity] || "Sortie"}${o.detail ? " · " + o.detail : ""} ${ts(o.at)}`,
          description: `Rendez-vous à ${hhmm(o.at)}, proposée par **${o.byPseudo}**.\n${o.note ? "> " + o.note + "\n" : ""}**${players.length}/${o.slots}** inscrits : ${players.join(", ")}\n${players.length < o.slots ? `[Il reste ${o.slots - players.length} place(s), inscris-toi](${SITE}membres.html#sorties)` : "Complet !"}`,
          color: 0x55ff55,
        });
      }
    } catch (e) { console.error("Sorties :", e.message); }
  }

  const watched = Array.isArray(cfg.jacob) ? cfg.jacob : [];
  if (watched.length) {
    try {
      const r = await fetch("https://jacobs.strassburger.dev/api/jacobcontests", { headers: UA });
      const list = (await r.json()).map(c => ({ t: c.timestamp < 1e12 ? c.timestamp * 1000 : +c.timestamp, crops: c.cropNames || [] }));
      for (const c of list.filter(c => c.t > now - 2 * MIN && c.t <= until)) {
        const hit = c.crops.filter(x => watched.includes(x));
        if (!hit.length) continue;
        once(`j:${c.t}`, 86400000, {
          title: `🌾 Jacob's Contest ${ts(c.t)}`,
          description: `Cultures : ${c.crops.map(x => `${CROP[x] || ""} **${x}**`).join(" · ")}\nSuivie${hit.length > 1 ? "s" : ""} par la guilde : ${hit.join(", ")}. Début à ${hhmm(c.t)}, 20 minutes.\n-# Données : jacobs.strassburger.dev`,
          color: 0xffaa00,
        });
      }
    } catch (e) { console.error("Jacob :", e.message); }
  }

  if (cfg.events) {
    const y = sbYear(now);
    for (const yy of [y, y + 1]) for (const [icon, name, [m, d]] of YEARLY) {
      const t = sbAt(yy, m, d);
      if (t > now - 2 * MIN && t <= until) once(`e:${name}:${t}`, 86400000, { title: `${icon} ${name} ${ts(t)}`, description: `Début à ${hhmm(t)}. [Détails dans le calendrier](${SITE}membres.html#calendrier)`, color: 0xc95cff });
    }
  }

  if (cfg.firesales) {
    try {
      const j = await (await fetch("https://api.hypixel.net/v2/skyblock/firesales", { headers: UA })).json();
      for (const f of (j.sales || []).filter(f => f.end > now)) {
        const name = f.item_id.split("_").map(w => w[0] + w.slice(1).toLowerCase()).join(" ");
        once(`f:${f.item_id}:${f.start}`, 30 * 86400000, { title: `🔥 Fire Sale : ${name}`, description: `${f.start > now ? "Commence " + ts(f.start) : "En cours"}, jusqu'à <t:${Math.floor(f.end / 1000)}:f>.\n${f.amount} exemplaires à ${f.price} gemmes.`, color: 0xff5555 });
      }
    } catch (e) { console.error("Fire sales :", e.message); }
  }

  for (let i = 0; i < embeds.length; i += 10) {
    const r = await fetch(WEBHOOK, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "404 RNG · Rappels", avatar_url: SITE + "logo.png", content: i === 0 && /^\d+$/.test(cfg.role || "") ? `<@&${cfg.role}>` : undefined, allowed_mentions: { roles: /^\d+$/.test(cfg.role || "") ? [cfg.role] : [] }, embeds: embeds.slice(i, i + 10) }) });
    if (!r.ok) console.error("Discord a refusé :", r.status, await r.text());
  }
  console.log(`${embeds.length} rappel(s) envoyé(s).`);
  await writeFile(STATE, JSON.stringify(state));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
