// Lit les cellules d'un fichier Excel (.xlsx), sans dépendance.
//
// Un .xlsx est un ZIP qui contient des fichiers XML : une feuille par fichier,
// et une liste commune de tous les textes. On lit seulement ce qu'il faut pour
// un tableau de coefficients : la valeur de chaque cellule (pour une formule,
// son dernier résultat calculé par Excel).
//
// Utilisé en local par generer-referentiel.mjs, sur des fichiers de confiance.
// La page web ne s'en sert jamais.

import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

// Les fichiers contenus dans le ZIP : nom → texte.
function ouvrirZip(octets) {
  // 1. La fin du ZIP dit où commence sa table des matières.
  const fin = octets.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (fin === -1) throw new Error('ce n’est pas un fichier .xlsx');
  let position = octets.readUInt32LE(fin + 16);
  const nombre = octets.readUInt16LE(fin + 10);

  // 2. Chaque entrée de la table donne le nom, la taille et la place du fichier.
  const fichiers = new Map();
  for (let i = 0; i < nombre; i++) {
    const methode = octets.readUInt16LE(position + 10);
    const taille = octets.readUInt32LE(position + 20);
    const longueurNom = octets.readUInt16LE(position + 28);
    const suite = octets.readUInt16LE(position + 30) + octets.readUInt16LE(position + 32);
    const local = octets.readUInt32LE(position + 42);
    const nom = octets.toString('utf8', position + 46, position + 46 + longueurNom);
    const debut = local + 30 + octets.readUInt16LE(local + 26) + octets.readUInt16LE(local + 28);
    const contenu = octets.subarray(debut, debut + taille);
    if (nom.endsWith('.xml') || nom.endsWith('.rels')) {
      fichiers.set(nom, (methode === 8 ? inflateRawSync(contenu) : contenu).toString('utf8'));
    }
    position += 46 + longueurNom + suite;
  }
  return fichiers;
}

const ENTITES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

// Le texte d'un morceau de XML : tous ses <t>, avec les caractères spéciaux rétablis.
function texteDe(xml) {
  return [...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)]
    .map((trouve) => trouve[1])
    .join('')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&(lt|gt|quot|apos|amp);/g, (_, nom) => ENTITES[nom]);
}

const attribut = (xml, nom) => new RegExp(`(?:^|\\s)${nom}="([^"]*)"`).exec(xml)?.[1] ?? null;

/**
 * @param {URL|string} chemin
 * @returns {{ date: string|null, feuilles: { nom: string, lignes: Object<string, string|number>[] }[] }}
 *   une ligne = { A: 'R5.01', B: 'Environnement…', C: 13 } ; date = dernière modification
 */
export function lireXlsx(chemin) {
  const fichiers = ouvrirZip(readFileSync(chemin));

  // 1. Les textes communs à toutes les feuilles.
  const textes = [...(fichiers.get('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((t) => texteDe(t[1]));

  // 2. Le nom des feuilles, et le fichier de chacune.
  const liens = new Map(
    [...fichiers.get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s([^>]*)>/g)].map(([, a]) => [
      attribut(a, 'Id'),
      attribut(a, 'Target').replace(/^\/?(?:xl\/)?/, 'xl/'),
    ]),
  );
  const feuilles = [...fichiers.get('xl/workbook.xml').matchAll(/<sheet\s([^>]*)>/g)].map(([, a]) => ({
    nom: attribut(a, 'name'),
    lignes: lireFeuille(fichiers.get(liens.get(attribut(a, 'r:id'))), textes),
  }));

  // 3. La date de dernière modification, « 2023-11-21 ».
  const date = /<dcterms:modified[^>]*>(\d{4}-\d{2}-\d{2})/.exec(fichiers.get('docProps/core.xml') ?? '')?.[1] ?? null;
  return { date, feuilles };
}

function lireFeuille(xml, textes) {
  return [...xml.matchAll(/<row\s[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, contenu = '']) => {
    const ligne = {};
    for (const [, attributs, cellule = ''] of contenu.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const colonne = /^[A-Z]+/.exec(attribut(attributs, 'r'))[0];
      const brut = /<v>([^<]*)<\/v>/.exec(cellule)?.[1];
      const type = attribut(attributs, 't');
      if (type === 's') ligne[colonne] = textes[Number(brut)];
      else if (type === 'inlineStr') ligne[colonne] = texteDe(cellule);
      else if (brut !== undefined) ligne[colonne] = type === 'str' ? brut : Number(brut);
    }
    return ligne;
  });
}
