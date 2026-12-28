// Génère le référentiel des coefficients à partir des tableaux officiels de
// l'IUT, rangés dans prive/ (dossier ignoré par Git : ces documents ne vont
// jamais dans le dépôt, seulement leurs coefficients). Informatique : des PDF.
// GEA : des fichiers Excel, un par parcours, une feuille par semestre.
//
// Lancement : npm run referentiel
//             (ou : node scripts/generer-referentiel.mjs [dossier des PDF])
//
// Il écrit deux fichiers au contenu identique :
//   - data/referentiel.json : facile à lire et à comparer aux PDF ;
//   - data/referentiel.js   : le même objet en module ES, chargé par la page.
//     (La CSP « connect-src 'none' » interdit à la page de lire un .json :
//     un module .js, lui, se charge comme les autres scripts du site.)
//
// Il s'arrête avec une erreur si un tableau ne se lit pas parfaitement :
// total qui ne tombe pas juste, code en double, semestre inattendu…

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// Le « build legacy » de pdf.js est la version prévue pour Node.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

import { elementsDeLaPage } from '../js/lecture-pdf.js';
import { importerCoefficients, RAISON_AVANT_EN_TETE } from '../js/import-coefficients.js';
import { lireXlsx } from './lire-xlsx.mjs';

// Les formations proposées par l'app.
//   parcours : le nom complet de chaque parcours ;
//   releveVerifie : l'import du relevé a été contrôlé sur de vrais relevés.
const FORMATIONS = {
  informatique: {
    nom: 'Informatique',
    releveVerifie: true,
    parcours: {
      DACS: 'Déploiement d’applications communicantes et sécurisées',
      RA: 'Réalisation d’applications : conception, développement, validation',
    },
  },
  gea: {
    nom: 'GEA',
    releveVerifie: false,
    parcours: {
      CG2P: 'Contrôle de gestion et pilotage de la performance',
      GC2F: 'Gestion comptable, fiscale et financière',
      GEMA: 'Gestion, entrepreneuriat et management d’activités',
      GPRH: 'Gestion et pilotage des ressources humaines',
    },
  },
};

// Codes à corriger dans les fichiers de GEA. L'intitulé doit correspondre
// exactement : si l'IUT corrige son fichier, le script s'arrête et le dit.
const MAUVAIS_SEMESTRE = 'ligne du semestre 6 numérotée comme au semestre 5';
const DEUX_MOITIES =
  'le tableau donne deux lignes R5.10 : au programme national, R5.10 réunit la comptabilité approfondie et la révision comptable';
const CORRECTIONS = [
  { parcours: 'GPRH', semestre: 6, code: 'R5.03', intitule: 'Traitement numérique des données', corrige: 'R6.03', raison: MAUVAIS_SEMESTRE },
  { parcours: 'GPRH', semestre: 6, code: 'R5.04', intitule: 'Expression Communication et culture générale', corrige: 'R6.04', raison: MAUVAIS_SEMESTRE },
  { parcours: 'GPRH', semestre: 6, code: 'R5.05', intitule: 'Anglais appliqué aux affaires', corrige: 'R6.05', raison: MAUVAIS_SEMESTRE },
  { parcours: 'GEMA', semestre: 6, code: 'S5.02', intitule: 'Piloter l’e-réputation d’une organisation', corrige: 'S6.02', raison: MAUVAIS_SEMESTRE },
  { parcours: 'GC2F', semestre: 5, code: 'R5.10', intitule: 'Comptabilité approfondie', corrige: 'R5.10-1', raison: DEUX_MOITIES },
  { parcours: 'GC2F', semestre: 5, code: 'R5.10', intitule: 'Révision comptable', corrige: 'R5.10-2', raison: DEUX_MOITIES },
];

// Fautes de frappe des intitulés de GEA, corrigées pour l'affichage.
const FAUTES = [
  ['appronfondies', 'approfondies'],
  [/établissements public$/, 'établissements publics'],
];

// Les tableaux à lire : année, parcours, et nom du fichier dans prive/.
const SOURCES = [
  { annee: 1, parcours: 'commun', fichier: 'Tableau coefficients.pdf' },
  { annee: 2, parcours: 'RA', fichier: 'BUT2_Coefficients_ParcoursRA.pdf' },
  { annee: 2, parcours: 'DACS', fichier: 'BUT2_Coefficients_ParcoursDACS.pdf' },
  { annee: 3, parcours: 'RA', fichier: 'BUT3_Coefficients_ParcoursRA.pdf' },
  { annee: 3, parcours: 'DACS', fichier: 'BUT3_Coefficients_ParcoursDACS.pdf' },
  // GEA : seule la 3e année est disponible pour l'instant.
  { formation: 'gea', annee: 3, parcours: 'CG2P', fichier: 'COEFF_CG2P.xlsx' },
  { formation: 'gea', annee: 3, parcours: 'GC2F', fichier: 'COEFF_GC2F.xlsx' },
  { formation: 'gea', annee: 3, parcours: 'GEMA', fichier: 'COEFF_GEMA.xlsx' },
  { formation: 'gea', annee: 3, parcours: 'GPRH', fichier: 'COEFF_GPRH.xlsx' },
];

// Les chemins sont calculés à partir de l'emplacement de ce script : le
// résultat est le même quel que soit le dossier d'où on le lance.
const racine = new URL('../', import.meta.url);
// Dossier des PDF : celui donné au lancement, sinon prive/ (le « / » final
// indique un dossier).
const dossierPdf = process.argv[2] ? pathToFileURL(`${resolve(process.argv[2])}/`) : new URL('prive/', racine);
const dossierData = new URL('data/', racine);

/**
 * Lit un PDF comme l'app : mêmes éléments texte, mêmes positions
 * (elementsDeLaPage, de js/lecture-pdf.js).
 *
 * @returns {Promise<{ elements: object[], date: string|null }>}
 */
async function lirePdf(chemin) {
  const tache = pdfjs.getDocument({
    data: new Uint8Array(readFileSync(chemin)),
    isEvalSupported: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  try {
    const documentPdf = await tache.promise;
    const elements = [];
    for (let numero = 1; numero <= documentPdf.numPages; numero++) {
      const page = await documentPdf.getPage(numero);
      const contenu = await page.getTextContent();
      elements.push(...elementsDeLaPage(contenu.items, page.getViewport({ scale: 1 }), numero));
    }
    // Date de création du document, écrite par le logiciel qui l'a produit :
    // « D:20220901181502+02'00' » → « 2022-09-01 ».
    const { info } = await documentPdf.getMetadata();
    const trouve = /^D:(\d{4})(\d{2})(\d{2})/.exec(info?.CreationDate ?? '');
    return { elements, date: trouve ? `${trouve[1]}-${trouve[2]}-${trouve[3]}` : null };
  } finally {
    await tache.destroy();
  }
}

/**
 * Lit un tableau Excel de GEA : A = code, B = intitulé, C à G = une UE par
 * colonne. Renvoie la même forme que importerCoefficients, plus « corrections ».
 */
function lireTableauGea({ parcours, fichier }) {
  const { date, feuilles } = lireXlsx(new URL(fichier, dossierPdf));
  const erreurs = [];
  const corrections = [];
  const aFaire = new Set(CORRECTIONS.filter((c) => c.parcours === parcours));

  const semestres = feuilles.map(({ nom, lignes }) => {
    const numero = Number(/(\d)$/.exec(nom)?.[1]);

    // 1. La ligne des titres donne l'UE de chaque colonne : { C: 'UE5.1', … }.
    const colonnes = {};
    const titres = lignes.find((ligne) => /^UE\d\.\d$/.test(ligne.C ?? ''));
    for (const [colonne, texte] of Object.entries(titres)) colonnes[colonne] = texte.trim();
    const parUe = (ligne) =>
      Object.fromEntries(
        Object.entries(colonnes)
          .filter(([colonne]) => ligne[colonne] > 0) // « NE » (non évalué), 0 ou vide : aucun coefficient
          .map(([colonne, ue]) => [ue, ligne[colonne]]),
      );

    // 2. Chaque ligne avec un code, et les deux totaux imprimés.
    const semestre = { numero, ues: Object.values(colonnes).map((code) => ({ code })), lignes: [], totaux: {} };
    for (const ligne of lignes) {
      const intitule = String(ligne.B ?? '').replace(/'/g, '’').replace(/\s+/g, ' ').trim();
      if (/^total sae/i.test(intitule)) semestre.totaux.sae = parUe(ligne);
      if (/^total ressources/i.test(intitule)) semestre.totaux.ressources = parUe(ligne);
      let code = String(ligne.A ?? '').trim();
      if (!/^[RS]\d\./.test(code)) continue;

      const correction = [...aFaire].find((c) => c.semestre === numero && c.code === code && c.intitule === intitule);
      if (correction) {
        aFaire.delete(correction);
        corrections.push({ semestre: numero, lu: code, corrige: correction.corrige, raison: correction.raison });
        code = correction.corrige;
      }
      if (Number(code[1]) !== numero) erreurs.push({ message: `S${numero} : code ${code} d’un autre semestre (« ${intitule} »).` });
      semestre.lignes.push({
        type: code.startsWith('R') ? 'ressource' : 'sae',
        code,
        alias: aliasGea(code, parcours),
        libelle: FAUTES.reduce((texte, [faute, juste]) => texte.replace(faute, juste), intitule),
        coefs: parUe(ligne),
      });
    }

    // 3. Contrôles : codes uniques, totaux recalculés = totaux imprimés, 100 par UE.
    const codes = semestre.lignes.map((ligne) => ligne.code);
    for (const code of new Set(codes.filter((c, i) => codes.indexOf(c) !== i))) {
      erreurs.push({ message: `S${numero} : code ${code} en double.` });
    }
    const somme = (type, ue) => semestre.lignes.filter((l) => l.type === type).reduce((t, l) => t + (l.coefs[ue] ?? 0), 0);
    for (const { code: ue } of semestre.ues) {
      const [sae, ressources] = [somme('sae', ue), somme('ressource', ue)];
      if (sae !== semestre.totaux.sae?.[ue] || ressources !== semestre.totaux.ressources?.[ue] || sae + ressources !== 100) {
        erreurs.push({ message: `S${numero}, ${ue} : totaux ${sae} + ${ressources}, différents du tableau ou de 100.` });
      }
    }
    return semestre;
  });

  for (const { semestre, code, intitule } of aFaire) {
    erreurs.push({ message: `S${semestre} : correction inutile, « ${code} ${intitule} » n’est plus dans le fichier.` });
  }
  return { date, corrections, resultat: { semestres, rapport: { erreurs, ignore: [] } } };
}

// Au programme national, les lignes propres à un parcours portent son nom :
// « R5.GC2F.09 », « SAE5.GC2F.02 ». Le relevé peut les écrire ainsi.
function aliasGea(code, parcours) {
  const trouve = /^([RS]\d)\.(\d{2})$/.exec(code);
  if (!trouve) return [];
  const noms = parcours === 'CG2P' ? ['CG2P', 'CGPP'] : [parcours]; // l'IUT écrit aussi CGPP
  return noms.map((nom) => `${trouve[1]}.${nom}.${trouve[2]}`);
}

/**
 * Lit un tableau et le transforme en entrée du référentiel.
 * Lève une erreur au moindre doute : on ne publie pas un référentiel faux.
 */
async function lireTableau(source) {
  const { formation, annee, fichier } = source;
  let date;
  let resultat;
  let corrections = [];
  if (formation === 'gea') {
    ({ date, corrections, resultat } = lireTableauGea(source));
  } else {
    const pdf = await lirePdf(new URL(fichier, dossierPdf));
    date = pdf.date;
    resultat = importerCoefficients(pdf.elements);
  }

  // 1. Toute erreur de l'analyseur (total faux, code en double…) arrête tout.
  if (resultat.rapport.erreurs.length > 0) {
    const messages = resultat.rapport.erreurs.map((erreur) => `  - ${erreur.message}`).join('\n');
    throw new Error(`${fichier} : le tableau ne se lit pas parfaitement.\n${messages}`);
  }

  // 2. Une année contient deux semestres : 1 et 2, 3 et 4, ou 5 et 6.
  const attendus = [annee * 2 - 1, annee * 2];
  const lus = resultat.semestres.map((semestre) => semestre.numero);
  if (lus.join(',') !== attendus.join(',')) {
    throw new Error(`${fichier} : semestres ${lus.join(', ') || 'aucun'} trouvés, ${attendus.join(' et ')} attendus.`);
  }

  // 3. Le référentiel garde, pour chaque semestre : ses UE (avec leurs totaux
  //    imprimés, pour le contrôle) et chaque ligne avec ses coefficients.
  const semestres = resultat.semestres.map((semestre) => ({
    numero: semestre.numero,
    ues: semestre.ues.map((ue) => ({
      code: ue.code,
      // Les tableaux ne donnent que le code des UE, pas leur intitulé.
      intitule: null,
      totalSae: semestre.totaux.sae[ue.code] ?? 0,
      totalRessources: semestre.totaux.ressources[ue.code] ?? 0,
    })),
    lignes: semestre.lignes.map((ligne) => ({
      type: ligne.type,
      code: ligne.code,
      alias: ligne.alias,
      intitule: ligne.libelle,
      coefs: ligne.coefs,
    })),
  }));

  // Les corrections de code sont écrites dans le référentiel : rien n'est changé en silence.
  const document = corrections.length > 0 ? { fichier, date, corrections } : { fichier, date };
  return { document, semestres, rapport: resultat.rapport };
}

/**
 * Résumé à comparer aux PDF : nombre d'UE et de lignes par semestre, et les
 * lignes qui méritent un coup d'œil.
 */
function resumer({ formation = 'informatique', annee, parcours }, { document, semestres, rapport }) {
  const nomAnnee = annee === 1 ? '1re' : `${annee}e`;
  const lignesResume = [`\n${FORMATIONS[formation].nom}, ${nomAnnee} année, ${parcours} (${document.fichier}, ${document.date ?? 'date inconnue'})`];
  for (const semestre of semestres) {
    const ressources = semestre.lignes.filter((ligne) => ligne.type === 'ressource');
    const sae = semestre.lignes.filter((ligne) => ligne.type === 'sae');
    lignesResume.push(
      `  S${semestre.numero} : ${semestre.ues.length} UE (${semestre.ues.map((ue) => ue.code).join(' ')}), ` +
        `${ressources.length} ressources, ${sae.length} lignes du pôle SAE`,
    );
    // Lignes à regarder : sans intitulé, ou sans aucun coefficient ce semestre.
    for (const ligne of semestre.lignes) {
      if (!ligne.intitule) {
        lignesResume.push(`    ? ${ligne.code} : aucun intitulé dans le tableau`);
      }
      if (Object.keys(ligne.coefs).length === 0) {
        lignesResume.push(`    ? ${ligne.code} ${ligne.intitule} : aucun coefficient ce semestre`);
      }
    }
  }
  for (const { semestre, lu, corrige, raison } of document.corrections ?? []) {
    lignesResume.push(`    corrigé (S${semestre}) : ${lu} → ${corrige} (${raison})`);
  }
  // Lignes écartées DANS le tableau (titres, ECTS…) : une d'elles pourrait
  // être la suite d'un intitulé écrit sur deux lignes.
  for (const { page, texte, raison } of rapport.ignore) {
    if (raison !== RAISON_AVANT_EN_TETE) {
      lignesResume.push(`    écartée (page ${page}) : « ${texte} » (${raison})`);
    }
  }
  return lignesResume.join('\n');
}

// ---------- Programme principal ----------

const referentiel = {
  source:
    'Tableaux des coefficients de l’IUT de Metz. BUT Informatique : BUT1 tronc commun, BUT2 et BUT3 parcours RA et DACS. ' +
    'BUT GEA : BUT3, les quatre parcours. La date de chaque document est sa date de création (PDF) ou de dernière modification (Excel).',
  genereLe: new Date().toISOString().slice(0, 10),
  generePar: 'scripts/generer-referentiel.mjs',
  remarque: 'Les tableaux ne donnent pas l’intitulé des UE : il vaut null.',
  formations: Object.fromEntries(Object.entries(FORMATIONS).map(([id, formation]) => [id, { ...formation, annees: {} }])),
};

const resumes = [];
try {
  for (const source of SOURCES) {
    const tableau = await lireTableau(source);
    const { annees } = referentiel.formations[source.formation ?? 'informatique'];
    annees[source.annee] ??= {};
    annees[source.annee][source.parcours] = { document: tableau.document, semestres: tableau.semestres };
    resumes.push(resumer(source, tableau));
  }
} catch (erreur) {
  // On n'écrit RIEN : l'ancien référentiel reste en place.
  console.error(`\nÉchec, aucun fichier écrit.\n${erreur.message}`);
  process.exit(1);
}

mkdirSync(dossierData, { recursive: true });
const json = `${JSON.stringify(referentiel, null, 2)}\n`;
writeFileSync(new URL('referentiel.json', dossierData), json);
writeFileSync(
  new URL('referentiel.js', dossierData),
  '// Fichier GÉNÉRÉ par scripts/generer-referentiel.mjs (npm run referentiel) :\n' +
    '// ne pas le modifier à la main. Même contenu que data/referentiel.json, en\n' +
    '// module ES : la page le charge comme ses autres scripts.\n' +
    `export default ${json.trimEnd()};\n`,
);

console.log(resumes.join('\n'));
console.log(`\nÉcrits : ${fileURLToPath(new URL('referentiel.json', dossierData))} et referentiel.js`);
