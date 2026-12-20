// Relève les chiffres publics des chaînes YouTube de Fial Labs et les écrit dans stats.json.
// Deux sources : l'API YouTube si une clé est rangée dans les secrets du dépôt, sinon la page
// publique de la chaîne. Aucune clé n'est jamais écrite dans un fichier publié.
import fs from "node:fs";

const CLE = process.env.YOUTUBE_API_KEY || "";
const JOURS_GARDES = 400;
const dossier = "youtube";
const chaines = JSON.parse(fs.readFileSync(`${dossier}/chaines.json`, "utf8")).chaines;
const maintenant = new Date();
const jour = maintenant.toISOString().slice(0, 10);

const lire = (nom, defaut) => {
  try { return JSON.parse(fs.readFileSync(`${dossier}/${nom}`, "utf8")); } catch { return defaut; }
};
const historique = lire("historique.json", {});

// « 7 839 » donne 7839, « 1,2 k » donne 1200. Les espaces peuvent être insécables.
const enNombre = texte => {
  if (texte === undefined || texte === null) return null;
  const t = String(texte).replace(/[\u00a0\u202f\u2009]/g, " ").trim();
  const m = t.match(/([0-9][0-9 .,]*)\s*([kKmMbB])?/);
  if (!m) return null;
  const n = parseFloat(m[1].replace(/[ .]/g, "").replace(",", "."));
  if (!isFinite(n)) return null;
  const suffixe = (m[2] || "").toLowerCase();
  return Math.round(n * (suffixe === "k" ? 1e3 : suffixe === "m" ? 1e6 : suffixe === "b" ? 1e9 : 1));
};

const parApi = async handle => {
  const adresse = "https://www.googleapis.com/youtube/v3/channels"
    + "?part=snippet,statistics&forHandle=" + encodeURIComponent(handle) + "&key=" + CLE;
  const reponse = await fetch(adresse);
  if (!reponse.ok) throw new Error(`API ${reponse.status}`);
  const chaine = (await reponse.json()).items?.[0];
  if (!chaine) return null;
  const s = chaine.statistics || {};
  return {
    source: "api",
    id: chaine.id,
    titre: chaine.snippet?.title ?? handle,
    vues: enNombre(s.viewCount),
    abonnes: s.hiddenSubscriberCount ? null : enNombre(s.subscriberCount),
    videos: enNombre(s.videoCount),
  };
};

const parPage = async handle => {
  const adresse = "https://www.youtube.com/" + encodeURIComponent(handle) + "/about";
  const reponse = await fetch(adresse, {
    headers: {
      "Accept-Language": "fr-FR,fr;q=0.9",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Cookie: "CONSENT=YES+1",
    },
  });
  if (!reponse.ok) throw new Error(`page ${reponse.status}`);
  const page = await reponse.text();
  const cherche = motif => (page.match(motif) || [])[1] ?? null;
  const vues = cherche(/"viewCountText":"([^"]+)"/);
  const abonnes = cherche(/"subscriberCountText":"([^"]+)"/);
  const id = cherche(/"externalId":"(UC[^"]+)"/);
  if (!id) return null;
  // Une chaîne neuve n'affiche aucun compteur : c'est bien zéro, pas une absence de donnée.
  const vide = vues === null && abonnes === null;
  if (vide) return {
    source: "page-vide",
    id,
    titre: (cherche(/<title>([^<]*)<\/title>/) || handle).replace(/\s*-\s*YouTube\s*$/, "").trim(),
    vues: 0, abonnes: 0, videos: 0,
  };
  return {
    source: "page",
    id,
    titre: (cherche(/<title>([^<]*)<\/title>/) || handle).replace(/\s*-\s*YouTube\s*$/, "").trim(),
    vues: enNombre(vues),
    abonnes: enNombre(abonnes),
    videos: enNombre(cherche(/accessibilityLabel":"[^"]*?,\s*([0-9][0-9 .,]*\s*[kKmMbB]?)\s*vid/)),
  };
};

const releves = [];
const manquantes = [];

for (const handle of chaines) {
  let ligne = null;
  const essais = CLE ? [parApi, parPage] : [parPage];
  for (const essai of essais) {
    try { ligne = await essai(handle); } catch (e) { console.error(`${handle} : ${e.message}`); }
    if (ligne) break;
  }
  if (!ligne) { manquantes.push(handle); continue; }
  releves.push({ handle, ...ligne });

  // Un relevé par jour et par chaîne : le dernier de la journée l'emporte.
  const suivi = historique[handle] || (historique[handle] = {});
  suivi[jour] = { vues: ligne.vues, abonnes: ligne.abonnes, videos: ligne.videos };
  const jours = Object.keys(suivi).sort();
  for (const vieux of jours.slice(0, Math.max(0, jours.length - JOURS_GARDES))) delete suivi[vieux];
}

if (!releves.length) { console.error("Aucune chaîne relevée, rien n'est écrit."); process.exit(1); }

fs.writeFileSync(`${dossier}/stats.json`,
  JSON.stringify({ releve: maintenant.toISOString(), chaines: releves }, null, 2) + "\n");
fs.writeFileSync(`${dossier}/historique.json`, JSON.stringify(historique, null, 2) + "\n");
console.log(`${releves.length} chaîne(s) relevée(s).` + (manquantes.length ? ` Introuvables : ${manquantes.join(", ")}` : ""));
