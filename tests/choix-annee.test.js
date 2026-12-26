// Tests de js/choix-annee.js : le choix « année + parcours » crée les
// semestres à partir du référentiel (data/referentiel.json, coefficients
// publics de l'IUT). Le relevé utilisé est INVENTÉ (fixture).

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import referentiel from '../data/referentiel.js';
import { codeUe, creerSemestre } from '../js/modele.js';
import { importerNotes } from '../js/import-notes.js';
import { preparerImportReleve } from '../js/remplissage.js';
import {
  parcoursDe,
  semestresDe,
  nomAnnee,
  creerSemestresAnnee,
  reconnaitreAnnee,
  preparerReleveComplet,
} from '../js/choix-annee.js';

function fabriqueIds() {
  let compteur = 0;
  return () => `t${++compteur}`;
}

// Une ligne d'un semestre, par son code.
function ligne(semestre, code) {
  const trouvee = semestre.elements.find((element) => element.code === code);
  assert.ok(trouvee, `ligne ${code} absente`);
  return trouvee;
}

// Les coefficients d'une ligne, avec le CODE des UE : { 'UE4.3': '10' }.
function coefsParCode(semestre, numero, element) {
  return Object.fromEntries(
    Object.entries(element.coefs).map(([id, coef]) => [codeUe(numero, semestre.ues.find((ue) => ue.id === id).numero), coef]),
  );
}

describe('choix de l’année et du parcours', () => {
  test('parcours proposés : tronc commun en 1re année, DACS et RA ensuite', () => {
    assert.deepEqual(parcoursDe(referentiel, 1), ['commun']);
    assert.deepEqual(parcoursDe(referentiel, 2), ['DACS', 'RA']);
    assert.deepEqual(parcoursDe(referentiel, 3), ['DACS', 'RA']);
    assert.deepEqual(parcoursDe(referentiel, 4), []);
  });

  test('semestres et nom d’une année', () => {
    assert.deepEqual([1, 2, 3].map(semestresDe), [[1, 2], [3, 4], [5, 6]]);
    assert.deepEqual([1, 2, 3].map(nomAnnee), ['1re', '2e', '3e']);
  });

  test('2e année DACS : S3 et S4, avec leurs UE, leurs lignes et leurs coefficients, sans aucune note', () => {
    const semestres = creerSemestresAnnee(referentiel, 2, 'DACS', fabriqueIds());
    assert.deepEqual(Object.keys(semestres), ['3', '4']);
    const s4 = semestres[4];
    assert.deepEqual(s4.ues.map((ue) => ue.numero), [1, 2, 3, 4, 5, 6]);

    // La ressource de parcours porte le code du relevé, et garde l'autre en alias.
    const virtualisation = ligne(s4, 'R4.B.08');
    assert.deepEqual(virtualisation.alias, ['R4.08']);
    assert.equal(virtualisation.intitule, 'Virtualisation');
    assert.deepEqual(coefsParCode(s4, 4, virtualisation), { 'UE4.3': '10' });

    // Aucune note, aucun malus.
    for (const semestre of Object.values(semestres)) {
      assert.equal(semestre.malus, '');
      assert.ok(semestre.elements.every((element) => element.evaluations.length === 0));
    }
    // Le portfolio du S3 n'a aucun coefficient : il n'est pas créé.
    assert.ok(!semestres[3].elements.some((element) => element.code === 'S3.PF'));
  });

  test('3e année : les UE du parcours (DACS 1, 3, 6 ; RA 1, 2, 6)', () => {
    const dacs = creerSemestresAnnee(referentiel, 3, 'DACS', fabriqueIds());
    const ra = creerSemestresAnnee(referentiel, 3, 'RA', fabriqueIds());
    assert.deepEqual(dacs[5].ues.map((ue) => ue.numero), [1, 3, 6]);
    assert.deepEqual(ra[5].ues.map((ue) => ue.numero), [1, 2, 6]);
    assert.ok(dacs[5].elements.some((element) => element.code === 'R5.B.01'));
    assert.ok(ra[5].elements.some((element) => element.code === 'R5.A.01'));
  });

  test('chaque UE créée totalise 100 (pôle SAE + pôle ressources)', () => {
    for (const annee of [1, 2, 3]) {
      for (const parcours of parcoursDe(referentiel, annee)) {
        for (const [numero, semestre] of Object.entries(creerSemestresAnnee(referentiel, annee, parcours, fabriqueIds()))) {
          for (const ue of semestre.ues) {
            const total = semestre.elements.reduce((cumul, element) => cumul + Number(element.coefs[ue.id] ?? 0), 0);
            assert.equal(total, 100, `${annee} ${parcours} S${numero} UE${numero}.${ue.numero}`);
          }
        }
      }
    }
  });

  test('ne dépend pas de la saisie : deux choix identiques donnent les mêmes semestres', () => {
    assert.deepEqual(
      creerSemestresAnnee(referentiel, 1, 'commun', fabriqueIds()),
      creerSemestresAnnee(referentiel, 1, 'commun', fabriqueIds()),
    );
  });

  test('année ou parcours inconnu : erreur claire', () => {
    assert.throws(() => creerSemestresAnnee(referentiel, 1, 'DACS', fabriqueIds()), /1re année, parcours DACS/);
  });

  test('ensuite, le relevé inventé rattache ses notes de R4.B.10 à la ligne du référentiel', () => {
    const ids = fabriqueIds();
    const saisie = { 1: creerSemestre(), 2: creerSemestre(), 5: creerSemestre(), 6: creerSemestre() };
    Object.assign(saisie, creerSemestresAnnee(referentiel, 2, 'DACS', ids));
    const releve = importerNotes(JSON.parse(readFileSync(new URL('fixtures/releve-but2.json', import.meta.url), 'utf8')));
    const s4 = preparerImportReleve(saisie, releve, ids).semestres[4];
    const r4b10 = s4.elements.filter((element) => element.code === 'R4.B.10');
    assert.equal(r4b10.length, 1);
    assert.deepEqual(
      r4b10[0].evaluations.map((e) => [e.libelle, e.note, e.coef]),
      [['TP - coef 1,5', '16', '1,5']],
    );
    assert.deepEqual(coefsParCode(s4, 4, r4b10[0]), { 'UE4.2': '11', 'UE4.3': '4', 'UE4.4': '7' });
  });
});

describe('relevé importé sans choisir son année', () => {
  const fixture = (nom) => importerNotes(JSON.parse(readFileSync(new URL(`fixtures/${nom}`, import.meta.url), 'utf8')));
  const vides = () => Object.fromEntries([1, 2, 3, 4, 5, 6].map((numero) => [numero, creerSemestre()]));
  // Un relevé réduit à ce que regarde reconnaitreAnnee.
  const releve = (parcours, ...semestres) => ({
    parcours,
    semestres: semestres.map(([numero, ...codes]) => ({ numero, elements: codes.map((code) => ({ code })) })),
  });

  test('année par les semestres, parcours écrit ou deviné par les codes', () => {
    assert.deepEqual(reconnaitreAnnee(referentiel, releve(null, [1], [2])), { annee: 1, parcours: 'commun' });
    assert.deepEqual(reconnaitreAnnee(referentiel, releve('RA', [3])), { annee: 2, parcours: 'RA' });
    assert.deepEqual(reconnaitreAnnee(referentiel, releve(null, [3], [4, 'R4.A.10'])), { annee: 2, parcours: 'RA' });
    assert.deepEqual(reconnaitreAnnee(referentiel, releve(null, [5, 'R5.B.04'])), { annee: 3, parcours: 'DACS' });
  });

  test('au moindre doute : null (mêmes codes dans les deux parcours, deux années, aucun semestre)', () => {
    assert.equal(reconnaitreAnnee(referentiel, releve(null, [3, 'R3.01'])), null);
    assert.equal(reconnaitreAnnee(referentiel, releve('DACS', [3], [5])), null);
    assert.equal(reconnaitreAnnee(referentiel, releve('DACS')), null);
  });

  test('même résultat qu’en choisissant d’abord son année', () => {
    const lu = fixture('releve-but3.json');
    const sansChoix = preparerReleveComplet(referentiel, vides(), lu, fabriqueIds());
    assert.deepEqual(sansChoix.annee, { annee: 3, parcours: 'DACS' });
    assert.match(sansChoix.rapport.compris[0], /3e année, parcours DACS : reconnue/);

    const ids = fabriqueIds();
    const choisis = { ...vides(), ...creerSemestresAnnee(referentiel, 3, 'DACS', ids) };
    const avecChoix = preparerReleveComplet(referentiel, choisis, lu, ids);
    assert.equal(avecChoix.annee, null);
    const resume = (semestre) =>
      semestre.elements.map((e) => [e.code, Object.values(e.coefs), e.evaluations.map((v) => [v.note, v.coef])]);
    assert.deepEqual(resume(sansChoix.semestres[5]), resume(avecChoix.semestres[5]));
  });

  test('des coefficients déjà saisis ne sont pas remplacés', () => {
    const ids = fabriqueIds();
    const saisie = { ...vides(), ...creerSemestresAnnee(referentiel, 3, 'DACS', ids) };
    const element = ligne(saisie[5], 'R5.B.04');
    const [ue] = Object.keys(element.coefs);
    element.coefs[ue] = '99';
    const { semestres } = preparerReleveComplet(referentiel, saisie, fixture('releve-but3.json'), ids);
    assert.equal(ligne(semestres[5], 'R5.B.04').coefs[ue], '99');
  });

  test('mauvais parcours déjà choisi : signalé', () => {
    const ids = fabriqueIds();
    const saisie = { ...vides(), ...creerSemestresAnnee(referentiel, 3, 'RA', ids) };
    const { rapport } = preparerReleveComplet(referentiel, saisie, fixture('releve-but3.json'), ids);
    assert.match(rapport.aVerifier[0], /parcours DACS.*autre parcours/);
  });

  test('portfolio du S5, sans coefficient ni évaluation : rien à compléter', () => {
    const lu = {
      parcours: 'DACS', competences: [],
      semestres: [{ numero: 5, malus: null, ues: [], elements: [
        { type: 'portfolio', code: null, libelle: 'Portfolio', ue: 'UE5.1', officiel: { moyenne: null, resultat: null }, evaluations: [], matieres: [] },
      ] }],
      rapport: { lignesNonLues: 0, ignore: [], aVerifier: [], coefsInconnus: [], erreurs: [] },
    };
    const { semestres, rapport } = preparerReleveComplet(referentiel, vides(), lu, fabriqueIds());
    assert.deepEqual(rapport.aCompleter, []);
    assert.ok(!semestres[5].elements.some((e) => e.code === 'Portfolio'));
  });
});

describe('coefficients recopiés à la main depuis les PDF', () => {
  // Indépendant de l'analyseur : il a généré le référentiel, il ne peut pas
  // se contrôler lui-même.
  test('S5 et S6 du parcours DACS, UE par UE', () => {
    const [s5, s6] = referentiel.annees[3].DACS.semestres;
    const parUe = (semestre, ue) =>
      Object.fromEntries(semestre.lignes.filter((l) => l.coefs[ue]).map((l) => [l.code.replace(/\s/g, ''), l.coefs[ue]]));
    assert.deepEqual(parUe(s5, 'UE5.1'), { 'SAE5.B.01': 50, 'R5.B.04': 10, 'R5.B.05': 12, 'R5.B.06': 10, 'R5.B.07': 10, 'R5.B.12': 8 });
    assert.deepEqual(parUe(s5, 'UE5.3'), { 'SAE5.B.01': 50, 'R5.B.04': 2, 'R5.B.06': 10, 'R5.B.07': 4, 'R5.B.08': 13, 'R5.B.09': 10, 'R5.B.10': 7, 'R5.B.11': 2, 'R5.B.12': 2 });
    assert.deepEqual(parUe(s5, 'UE5.6'), { 'SAE5.B.01': 50, 'R5.B.01': 8, 'R5.B.02': 6, 'R5.B.03': 16, 'R5.B.05': 2, 'R5.B.11': 6, 'R5.B.12': 12 });
    assert.deepEqual(parUe(s6, 'UE6.1'), { 'SAE6.B.01': 10, PORTFOLIO: 5, 'S6.STAGE': 45, 'R6.B.05': 25, 'R6.B.06': 15 });
    assert.deepEqual(parUe(s6, 'UE6.6'), { 'SAE6.B.01': 10, PORTFOLIO: 5, 'S6.STAGE': 45, 'R6.B.01': 12, 'R6.B.02': 12, 'R6.B.03': 8, 'R6.B.04': 8 });
  });
});
