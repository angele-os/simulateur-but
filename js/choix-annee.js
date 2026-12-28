// Choix de la formation, de l'année et du parcours : crée les semestres de
// l'année à partir du référentiel des coefficients (data/referentiel.js).
//
// Le référentiel complet range une entrée par formation (informatique, gea).
// La plupart des fonctions reçoivent UNE formation : { nom, parcours, annees }.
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
 * Les années dont une formation a les coefficients : [1, 2, 3], ou [3] en GEA.
 *
 * @param {object} formation
 * @returns {number[]}
 */
export function anneesDe(formation) {
  return Object.keys(formation.annees).map(Number).sort();
}

/**
 * Nom complet d'un choix : « BUT GEA, 3e année, parcours GC2F ».
 */
export function nomChoix(formation, annee, parcours) {
  const base = `BUT ${formation.nom}, ${nomAnnee(annee)} année`;
  return parcours === 'commun' ? base : `${base}, parcours ${parcours}`;
}

/**
 * Les parcours proposés pour une année : ['commun'] en 1re année,
 * ['DACS', 'RA'] ensuite (dans l'ordre alphabétique).
 *
 * @param {object} formation une formation du référentiel
 * @param {number} annee 1, 2 ou 3
 * @returns {string[]}
 */
export function parcoursDe(formation, annee) {
  return Object.keys(formation.annees[annee] ?? {}).sort();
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
 * @param {object} formation une formation du référentiel
 * @param {number} annee 1, 2 ou 3
 * @param {string} parcours 'commun' en 1re année, 'DACS' ou 'RA' ensuite
 * @param {() => string} nouvelId fabrique un identifiant unique
 * @returns {Object<number, object>} n° de semestre → semestre neuf
 * @throws {Error} si cette année ou ce parcours n'est pas dans le référentiel
 */
export function creerSemestresAnnee(formation, annee, parcours, nouvelId) {
  // On remplit des semestres VIDES : le résultat ne dépend pas de ce qui
  // était saisi avant (app.js a déjà demandé confirmation).
  const tableau = tableauAnnee(formation, annee, parcours);
  const vides = Object.fromEntries(semestresDe(annee).map((numero) => [numero, creerSemestre()]));
  return preparerImportCoefficients(vides, tableau, nouvelId).semestres;
}

// Le tableau d'une année, sous la forme que renvoie importerCoefficients.
function tableauAnnee(formation, annee, parcours) {
  // 1. Le tableau de cette année et de ce parcours.
  const tableau = formation.annees[annee]?.[parcours];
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
 * @param {object} formation une formation du référentiel
 * @param {object} releve résultat de importerNotes
 * @returns {{ annee: number, parcours: string }|null} null au moindre doute
 */
export function reconnaitreAnnee(formation, releve) {
  // 1. Tous les semestres du relevé doivent être de la même année.
  const annees = new Set(releve.semestres.map((semestre) => Math.ceil(semestre.numero / 2)));
  const [annee] = annees;
  const proposes = parcoursDe(formation, annee);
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
      const cles = formation.annees[annee][parcours].semestres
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
 * @param {object} formation une formation du référentiel
 * @param {Object<number, object>} semestres état de la saisie des 6 semestres
 * @param {object} releve résultat de importerNotes
 * @param {() => string} nouvelId
 * @returns {object} la proposition de preparerImportReleve, plus
 *   « annee » : { annee, parcours } si les coefficients ont été ajoutés, sinon null
 */
export function preparerReleveComplet(formation, semestres, releve, nouvelId) {
  const reconnue = reconnaitreAnnee(formation, releve);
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
  const tableau = tableauAnnee(formation, annee, parcours);
  const aRemplir = tableau.semestres.filter(({ numero }) => !aDesCoefs(semestres[numero]));
  const ajoutes = preparerImportCoefficients(semestres, { ...tableau, semestres: aRemplir }, nouvelId).semestres;

  // 2. Le relevé, dans la saisie ainsi complétée.
  const proposition = preparerImportReleve({ ...semestres, ...ajoutes }, releve, nouvelId);
  proposition.semestres = { ...ajoutes, ...proposition.semestres };

  // 3. On dit ce qui a été reconnu, ou que le parcours choisi semble faux.
  const nom = nomChoix(formation, annee, parcours);
  if (aRemplir.length > 0) {
    const numeros = aRemplir.map(({ numero }) => `S${numero}`).join(' et ');
    proposition.rapport.compris.unshift(`${nom} : reconnue dans le relevé. Coefficients officiels ajoutés en ${numeros}.`);
  } else if (autreParcours(formation, semestres, annee, parcours)) {
    proposition.rapport.aVerifier.unshift(
      `Relevé reconnu : ${nom}. Mais les coefficients déjà en place sont ceux d’un autre parcours. Choisis le bon plus haut, puis réimporte ton relevé.`,
    );
  }
  return { ...proposition, annee: aRemplir.length > 0 ? reconnue : null };
}

/**
 * Vrai si la saisie contient des lignes propres à un AUTRE parcours de la
 * même année (R5.A.04 alors que le relevé est DACS).
 */
function autreParcours(formation, semestres, annee, parcours) {
  const clesDe = (nom) =>
    new Set(formation.annees[annee][nom].semestres.flatMap((s) => s.lignes.map((ligne) => cleCode(ligne.code))));
  const duReleve = clesDe(parcours);
  const saisies = semestresDe(annee).flatMap((n) => semestres[n].elements.map((element) => cleCode(element.code)));
  return parcoursDe(formation, annee)
    .filter((nom) => nom !== parcours)
    .some((nom) => {
      const propres = [...clesDe(nom)].filter((cle) => !duReleve.has(cle));
      return propres.some((cle) => saisies.includes(cle));
    });
}

/**
 * Prépare l'import d'un relevé dans la bonne formation : celle qu'il écrit
 * (« BUT Informatique »), sinon celle choisie sur la page. Sans aucune des
 * deux, on ne devine pas : les codes R1.01, R3.01… existent dans tous les BUT.
 *
 * @param {object} referentiel le référentiel complet
 * @param {string|null} choisie formation choisie sur la page, ou null
 * @param {Object<number, object>} semestres état de la saisie des 6 semestres
 * @param {object} releve résultat de importerNotes
 * @param {() => string} nouvelId
 * @returns {object} la proposition d'import ; « annee » contient aussi la formation
 */
export function preparerReleveFormation(referentiel, choisie, semestres, releve, nouvelId) {
  // 1. Quelle formation ?
  const id = releve.formation ?? choisie;
  const formation = referentiel.formations[id];
  if (!formation) {
    const proposition = preparerImportReleve(semestres, releve, nouvelId);
    if (releve.semestres.length > 0) {
      proposition.rapport.aVerifier.unshift(
        'Ta formation n’est pas écrite dans ce relevé. Choisis-la plus haut, puis réimporte ton relevé : les coefficients officiels seront ajoutés.',
      );
    }
    return { ...proposition, annee: null };
  }

  // 2. Des semestres créés pour une AUTRE formation : on repart de semestres
  //    vides, sinon les deux se mélangent. app.js demande confirmation.
  const aVider = [...new Set(releve.semestres.flatMap(({ numero }) => semestresDe(Math.ceil(numero / 2))))]
    .map((numero) => ({ numero, autre: formationDuSemestre(referentiel, semestres[numero], numero) }))
    .filter(({ autre }) => autre !== null && autre !== id);
  semestres = { ...semestres, ...Object.fromEntries(aVider.map(({ numero }) => [numero, creerSemestre()])) };

  // 3. Une année dont on n'a pas les coefficients (GEA, 1re et 2e année) :
  //    les notes sont importées, les coefficients restent à saisir.
  const sansTableau = releve.semestres
    .map(({ numero }) => Math.ceil(numero / 2))
    .find((annee) => !anneesDe(formation).includes(annee));
  let proposition;
  if (sansTableau !== undefined) {
    proposition = { ...preparerImportReleve(semestres, releve, nouvelId), annee: null };
    proposition.rapport.aVerifier.unshift(
      `Les coefficients de la ${nomAnnee(sansTableau)} année de ${formation.nom} ne sont pas encore intégrés. Tes notes sont importées : saisis les coefficients à la main.`,
    );
  } else {
    proposition = preparerReleveComplet(formation, semestres, releve, nouvelId);
  }

  proposition.semestres = {
    ...Object.fromEntries(aVider.map(({ numero }) => [numero, semestres[numero]])),
    ...proposition.semestres,
  };
  proposition.remplaces.unshift(
    ...aVider.map(({ numero, autre }) => `S${numero} · tout le semestre (BUT ${referentiel.formations[autre].nom})`),
  );

  // 4. Ce qui mérite un avertissement.
  if (releve.semestres.length > 0) {
    if (releve.formation && choisie && releve.formation !== choisie) {
      proposition.rapport.aVerifier.unshift(
        `Ce relevé est celui d’un BUT ${formation.nom}, pas ${referentiel.formations[choisie].nom} : vérifie que tu as choisi le bon fichier.`,
      );
    }
    if (!formation.releveVerifie) {
      proposition.rapport.aVerifier.unshift(
        `L’import n’a encore jamais été testé avec un vrai relevé de ${formation.nom}. Compare chaque note et chaque moyenne avec ton relevé.`,
      );
      proposition.rapport.aVerifier.push(...intitulesDifferents(releve, proposition.semestres));
    }
  }
  return { ...proposition, annee: proposition.annee && { formation: id, ...proposition.annee } };
}

/**
 * La formation dont vient un semestre de la saisie : celle dont les tableaux
 * contiennent plus de la moitié de ses lignes (même code ET même intitulé).
 * null pour un semestre vide ou saisi à la main.
 */
function formationDuSemestre(referentiel, semestre, numero) {
  for (const [id, { annees }] of Object.entries(referentiel.formations)) {
    for (const tableau of Object.values(annees[Math.ceil(numero / 2)] ?? {})) {
      const connues = new Set(
        tableau.semestres.find((s) => s.numero === numero).lignes.map((ligne) => `${ligne.code} ${ligne.intitule}`),
      );
      const communes = semestre.elements.filter((element) => connues.has(`${element.code} ${element.intitule}`)).length;
      if (communes > semestre.elements.length / 2) return id;
    }
  }
  return null;
}

// Les mots utiles d'un intitulé, sans accents : « Droit des sociétés » → droit, societes.
const motsDe = (texte) =>
  new Set(
    texte
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((mot) => mot.length > 3),
  );

/**
 * Lignes du relevé dont l'intitulé n'a aucun mot en commun avec la ligne de
 * même code du tableau : les codes ont peut-être été renumérotés, et la note
 * serait alors rangée au mauvais endroit.
 */
function intitulesDifferents(releve, semestres) {
  const messages = [];
  for (const { numero, elements } of releve.semestres) {
    for (const { code, libelle } of elements) {
      const ligne =
        code &&
        semestres[numero]?.elements.find((element) =>
          [element.code, ...(element.alias ?? [])].some((autre) => cleCode(autre) === cleCode(code)),
        );
      if (!ligne) continue;
      const [lus, attendus] = [motsDe(libelle), motsDe(ligne.intitule)];
      // Un début suffit : le relevé abrège souvent (« Compta » / « Comptabilité »).
      const proches = [...lus].some((mot) => [...attendus].some((autre) => autre.startsWith(mot) || mot.startsWith(autre)));
      if (lus.size > 0 && attendus.size > 0 && !proches) {
        messages.push(`S${numero} · ${code} : le relevé écrit « ${libelle} », le tableau « ${ligne.intitule} ». Vérifie que la note est sur la bonne ligne.`);
      }
    }
  }
  return messages;
}
