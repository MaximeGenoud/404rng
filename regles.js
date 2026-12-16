/* Règles de la guilde : texte par défaut et mise en forme très simple.
   « ## Titre » = titre de section, « - point » = liste, **gras**, ligne vide = nouveau paragraphe. */
export const DEFAULT_RULES = `## Le respect avant tout
- Pas d'insultes, de harcèlement ni de propos discriminants, en jeu comme sur Discord.
- On aide les débutants au lieu de se moquer.

## L'activité
- Pas besoin de jouer tous les jours, mais préviens un officier si tu pars plus de 2 semaines.
- Les comptes inactifs depuis longtemps sans prévenir peuvent être retirés pour laisser la place.

## Le jeu
- Respecte les règles d'Hypixel : pas de triche, pas de macro, pas d'arnaque.
- Pas d'arnaque entre membres. Les échanges se font via /trade, jamais « tu me paies d'abord ».

## Les défis et les sorties
- Les preuves envoyées sur la page Défis doivent être les tiennes et du jour.
- Si tu réserves une place dans une sortie, viens ou libère-la à l'avance.

## Les sanctions
- Avertissement, puis exclusion de la guilde en cas de récidive. Les officiers décident ensemble.`;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
export function rulesHtml(text) {
  const out = []; let list = null, para = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = [] } if (list) { out.push(`<ul>${list.map(l => `<li>${inline(l)}</li>`).join("")}</ul>`); list = null } };
  for (const raw of String(text || "").split("\n")) {
    const l = raw.trim();
    if (!l) { flush(); continue }
    if (l.startsWith("## ")) { flush(); out.push(`<h2>${inline(l.slice(3))}</h2>`); continue }
    if (/^[-*] /.test(l)) { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = [] } (list ||= []).push(l.slice(2)); continue }
    if (list) flush();
    para.push(l);
  }
  flush(); return out.join("");
}
