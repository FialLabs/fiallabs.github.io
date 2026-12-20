// Relève les chiffres publics des chaînes YouTube de Fial Labs et les écrit dans stats.json.
// La clé d'API vient des secrets du dépôt : elle n'est jamais écrite dans un fichier publié.
import fs from "node:fs";

const CLE = process.env.YOUTUBE_API_KEY;
if (!CLE) { console.error("Clé YOUTUBE_API_KEY absente."); process.exit(1); }

const JOURS_GARDES = 400;
const dossier = "youtube";
const chaines = JSON.parse(fs.readFileSync(`${dossier}/chaines.json`, "utf8")).chaines;
const maintenant = new Date();
const jour = maintenant.toISOString().slice(0, 10);

const lire = (nom, defaut) => {
  try { return JSON.parse(fs.readFileSync(`${dossier}/${nom}`, "utf8")); } catch { return defaut; }
};
const historique = lire("historique.json", {});

const nombre = v => (v === undefined || v === null ? null : Number(v));
const releves = [];
let manquantes = 0;

for (const handle of chaines) {
  const adresse = "https://www.googleapis.com/youtube/v3/channels"
    + "?part=snippet,statistics&forHandle=" + encodeURIComponent(handle) + "&key=" + CLE;
  const reponse = await fetch(adresse);
  if (!reponse.ok) {
    console.error(`${handle} : l'API répond ${reponse.status}`);
    process.exit(1);
  }
  const donnees = await reponse.json();
  const chaine = donnees.items && donnees.items[0];
  if (!chaine) { console.error(`${handle} : chaîne introuvable, elle est ignorée.`); manquantes++; continue; }
  const s = chaine.statistics || {};
  const ligne = {
    handle,
    id: chaine.id,
    titre: chaine.snippet ? chaine.snippet.title : handle,
    vues: nombre(s.viewCount),
    abonnes: s.hiddenSubscriberCount ? null : nombre(s.subscriberCount),
    videos: nombre(s.videoCount),
  };
  releves.push(ligne);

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
console.log(`${releves.length} chaîne(s) relevée(s), ${manquantes} introuvable(s).`);
