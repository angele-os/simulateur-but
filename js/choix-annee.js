// Choix de l'année et du parcours : crée les semestres de l'année à partir
// du référentiel des coefficients (data/referentiel.js).
//
// Fonctions pures : elles reçoivent le référentiel et ne touchent pas à la
// page. app.js leur passe le vrai référentiel ; les tests, le même ou un
// référentiel inventé.
//
// Choisir une année revient à importer le tableau officiel, déjà lu à
// l'avance : on donne le référentiel à preparerImportCoefficients, sous la
// forme que renvoie importerCoefficients. Les semestres obtenus sont donc
// exactement ceux qu'aurait donnés l'import du PDF.

import { creerSemestre, lireCoefUe } from './modele.js';
import { preparerImportCoefficients, preparerImportReleve, cleCode } from './remplissage.js';

/**
 * Les parcours proposés pour une année : ['commun'] en 1re année,
 * ['DACS', 'RA'] ensuite (dans l'ordre alphabétique).
 *
 * @param {object} referentiel
 * @param {number} annee 1, 2 ou 3
 * @returns {string[]}
 */
export function parcoursDe(referentiel, annee) {
  return Object.keys(referentiel.annees[annee] ?? {}).sort();
}

/**
 * Nom d'une année, à la française : 1 → « 1re », 2 → « 2e », 3 → « 3e ».
 *
 * @param {number} annee
 * @returns {string}
 */
export function nomAnnee(annee) {
  return annee === 1 ? '1re' : `${annee}e`;
}

/**
 * Les deux semestres d'une année : 1 → [1, 2], 2 → [3, 4], 3 → [5, 6].
 *
 * @param {number} annee
 * @returns {[number, number]}
 */
export function semestresDe(annee) {
  return [annee * 2 - 1, annee * 2];
}

/**
 * Crée les semestres d'une année : leurs UE, leurs ressources et SAE avec
 * leurs coefficients, sans aucune note ni malus.
 *
 * @param {object} referentiel
 * @param {number} annee 1, 2 ou 3
 * @param {string} parcours 'commun' en 1re année, 'DACS' ou 'RA' ensuite
 * @param {() => string} nouvelId fabrique un identifiant unique
 * @returns {Object<number, object>} n° de semestre → semestre neuf
 * @throws {Error} si cette année ou ce parcours n'est pas dans le référentiel
 */
export function creerSemestresAnnee(referentiel, annee, parcours, nouvelId) {
  // On remplit des semestres VIDES : le résultat ne dépend pas de ce qui
  // était saisi avant (app.js a déjà demandé confirmation).
  const tableau = tableauAnnee(referentiel, annee, parcours);
  const vides = Object.fromEntries(semestresDe(annee).map((numero) => [numero, creerSemestre()]));
  return preparerImportCoefficients(vides, tableau, nouvelId).semestres;
}

// Le tableau d'une année, sous la forme que renvoie importerCoefficients.
function tableauAnnee(referentiel, annee, parcours) {
  // 1. Le tableau de cette année et de ce parcours.
  const tableau = referentiel.annees[annee]?.[parcours];
  if (!tableau) {
    throw new Error(`Aucun tableau des coefficients pour la ${nomAnnee(annee)} année, parcours ${parcours}.`);
  }

  // 2. On le met sous la forme que renvoie importerCoefficients : des UE
  //    (seul leur code sert) et des lignes avec leur « libellé ».
  return {
    semestres: tableau.semestres.map((semestre) => ({
      numero: semestre.numero,
      ues: semestre.ues.map((ue) => ({ code: ue.code })),
      lignes: semestre.lignes.map((ligne) => ({
        type: ligne.type,
        code: ligne.code,
        alias: ligne.alias,
        libelle: ligne.intitule,
        coefs: ligne.coefs,
      })),
    })),
    rapport: { erreurs: [], ignore: [] },
  };
}

/**
 * Reconnaît l'année et le parcours d'un relevé : l'année par ses semestres,
 * le parcours par ce qu'il écrit (« PT DACS »), sinon par ses codes
 * (R4.B.10 → DACS, R4.A.10 → RA).
 *
 * @param {object} referentiel
 * @param {object} releve résultat de importerNotes
 * @returns {{ annee: number, parcours: string }|null} null au moindre doute
 */
export function reconnaitreAnnee(referentiel, releve) {
  // 1. Tous les semestres du relevé doivent être de la même année.
  const annees = new Set(releve.semestres.map((semestre) => Math.ceil(semestre.numero / 2)));
  const [annee] = annees;
  const proposes = parcoursDe(referentiel, annee);
  if (annees.size !== 1 || proposes.length === 0) {
    return null;
  }

  // 2. Tronc commun, ou parcours écrit dans le relevé.
  if (proposes.length === 1) {
    return { annee, parcours: proposes[0] };
  }
  if (proposes.includes(releve.parcours)) {
    return { annee, parcours: releve.parcours };
  }

  // 3. Sinon, le parcours qui a le plus de codes en commun. À égalité (S3
  //    seul : les deux parcours ont les mêmes codes), on ne choisit pas.
  const codes = new Set(releve.semestres.flatMap((s) => s.elements.map((e) => e.code).filter(Boolean)).map(cleCode));
  const scores = proposes
    .map((parcours) => {
      const cles = referentiel.annees[annee][parcours].semestres
        .flatMap((semestre) => semestre.lignes)
        .flatMap((ligne) => [ligne.code, ...ligne.alias])
        .map(cleCode);
      return { parcours, score: new Set(cles.filter((cle) => codes.has(cle))).size };
    })
    .sort((a, b) => b.score - a.score);
  return scores[0].score > scores[1].score ? { annee, parcours: scores[0].parcours } : null;
}

// Un semestre de la saisie a au moins un coefficient.
const aDesCoefs = (semestre) =>
  semestre.elements.some((element) => Object.values(element.coefs).some((texte) => lireCoefUe(texte).valeur > 0));

/**
 * Prépare l'import d'un relevé en ajoutant d'abord, si besoin, les
 * coefficients officiels de son année : importer le relevé suffit, sans
 * choisir son année avant. Des coefficients déjà présents (année choisie,
 * tableau importé, saisie) ne sont jamais remplacés.
 *
 * @param {object} referentiel
 * @param {Object<number, object>} semestres état de la saisie des 6 semestres
 * @param {object} releve résultat de importerNotes
 * @param {() => string} nouvelId
 * @returns {object} la proposition de preparerImportReleve, plus
 *   « annee » : { annee, parcours } si les coefficients ont été ajoutés, sinon null
 */
export function preparerReleveComplet(referentiel, semestres, releve, nouvelId) {
  const reconnue = reconnaitreAnnee(referentiel, releve);
  if (reconnue === null) {
    const proposition = preparerImportReleve(semestres, releve, nouvelId);
    if (releve.semestres.some(({ numero }) => semestres[numero] && !aDesCoefs(semestres[numero]))) {
      proposition.rapport.aVerifier.unshift(
        'Ton année ou ton parcours n’a pas été reconnu dans ce relevé. Choisis-les plus haut, puis réimporte ton relevé : les coefficients officiels seront ajoutés.',
      );
    }
    return { ...proposition, annee: null };
  }

  // 1. Les semestres de l'année qui n'ont encore aucun coefficient.
  const { annee, parcours } = reconnue;
  const tableau = tableauAnnee(referentiel, annee, parcours);
  const aRemplir = tableau.semestres.filter(({ numero }) => !aDesCoefs(semestres[numero]));
  const ajoutes = preparerImportCoefficients(semestres, { ...tableau, semestres: aRemplir }, nouvelId).semestres;

  // 2. Le relevé, dans la saisie ainsi complétée.
  const proposition = preparerImportReleve({ ...semestres, ...ajoutes }, releve, nouvelId);
  proposition.semestres = { ...ajoutes, ...proposition.semestres };

  // 3. On dit ce qui a été reconnu, ou que le parcours choisi semble faux.
  const nom = parcours === 'commun' ? `${nomAnnee(annee)} année` : `${nomAnnee(annee)} année, parcours ${parcours}`;
  if (aRemplir.length > 0) {
    const numeros = aRemplir.map(({ numero }) => `S${numero}`).join(' et ');
    proposition.rapport.compris.unshift(`${nom} : reconnue dans le relevé. Coefficients officiels ajoutés en ${numeros}.`);
  } else if (autreParcours(referentiel, semestres, annee, parcours)) {
    proposition.rapport.aVerifier.unshift(
      `Ce relevé est celui de la ${nom}, mais les coefficients déjà en place sont ceux d’un autre parcours. Choisis le bon plus haut, puis réimporte ton relevé.`,
    );
  }
  return { ...proposition, annee: aRemplir.length > 0 ? reconnue : null };
}

/**
 * Vrai si la saisie contient des lignes propres à un AUTRE parcours de la
 * même année (R5.A.04 alors que le relevé est DACS).
 */
function autreParcours(referentiel, semestres, annee, parcours) {
  const clesDe = (nom) =>
    new Set(referentiel.annees[annee][nom].semestres.flatMap((s) => s.lignes.map((ligne) => cleCode(ligne.code))));
  const duReleve = clesDe(parcours);
  const saisies = semestresDe(annee).flatMap((n) => semestres[n].elements.map((element) => cleCode(element.code)));
  return parcoursDe(referentiel, annee)
    .filter((nom) => nom !== parcours)
    .some((nom) => {
      const propres = [...clesDe(nom)].filter((cle) => !duReleve.has(cle));
      return propres.some((cle) => saisies.includes(cle));
    });
}
