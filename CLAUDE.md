# Consignes pour Claude Code — simulateur-but

## Le projet
Simulateur de moyennes du BUT Informatique et du BUT GEA (3e année) de l'IUT de Metz. On choisit d'abord sa formation, puis son année et son parcours. L'utilisateur saisit ses coefficients et ses notes. L'app calcule les moyennes des ressources, des pôles, des UE et des compétences, puis la note à viser.

Deux imports **facultatifs** pré-remplissent les champs :
- le PDF du tableau des coefficients ;
- le PDF « Détail des notes » téléchargé sur l'ENT.

La description précise de ces PDF et les règles de calcul vérifiées sont dans `docs/FORMAT-PDF.md`. **Lis ce fichier avant toute étape qui touche aux calculs ou aux imports.**

## Qui je suis
- Étudiant en BUT Informatique, parcours réseaux et cybersécurité. Je débute complètement en programmation.
- Réponds en français et tutoie-moi.

## Comment travailler avec moi
- C'est toi qui écris le code. Mon objectif est de le comprendre.
- **Avant de modifier** : explique simplement ce que tu vas faire et pourquoi. Si tu utilises un terme technique, explique-le.
- **Après** :
  - résume le rôle de chaque fichier modifié ;
  - donne les 2 ou 3 idées importantes à retenir, avec un exemple concret.
- Commente le code en français. Pour les calculs et l'analyse des PDF, commente chaque étape.
- Une seule étape à la fois.

## Règles techniques
- **Technologies** : HTML, CSS et JavaScript vanilla, en modules ES. Aucun framework.
- **Dépendances** : la seule est `pdfjs-dist`. Ses fichiers sont copiés dans `vendor/pdfjs/` et ne sont jamais chargés depuis un CDN. N'ajoute **aucune** autre dépendance, même en devDependencies, sans me demander.
- **Fichiers de logique** : `js/calcul.js`, `js/import-coefficients.js` et `js/import-notes.js` sont des fonctions pures.
  - Elles n'accèdent ni à la page (DOM) ni à pdf.js.
  - Elles sont testées avec node:test dans `tests/`.
  - Lance `npm test` après chaque changement et corrige jusqu'à ce que tout passe.
- **Lecture des PDF** : `js/lecture-pdf.js` est le seul fichier qui parle à pdf.js. Il renvoie une simple liste d'éléments texte `{ texte, x, y, taille, page }`. Les analyseurs travaillent sur cette liste, ce qui permet de les tester sans PDF.

## Données personnelles (non négociable)
- **Rien n'est stocké** : pas de localStorage, sessionStorage, IndexedDB ni cookies.
- **Rien n'est envoyé** : aucune requête réseau.
- **L'en-tête du relevé est ignoré** : on ne lit pas, n'affiche pas et ne conserve pas le nom, le n° de dossier, le NNE/INE ni l'e-mail.
- **Aucune vraie donnée dans le dépôt** : aucun vrai PDF ni vraie note. Les tests utilisent des données inventées, dans `tests/fixtures/`. Le dépôt est public.

## Comportement de l'app
- **La saisie manuelle fonctionne toujours, sans import.**
- **Un import ne fait que pré-remplir les champs.** Tout reste modifiable, ajoutable et supprimable.
- **Si un import ne comprend pas une partie, il le dit clairement.** Il n'invente jamais de valeur. Un coefficient inconnu (`Coef ??`) est demandé à l'utilisateur.

## Sécurité
- Jamais d'`innerHTML` avec une donnée venant de l'utilisateur ou d'un PDF : toujours `textContent`.
- CSP stricte : aucun script externe, aucun `unsafe-inline` ni `unsafe-eval`, `connect-src 'none'`.
- pdf.js est utilisé avec `isEvalSupported: false`. On impose aussi des limites de taille et de nombre de pages.

## Formations
- `data/referentiel.js` range les coefficients par formation : `formations.informatique` et `formations.gea`. Il est généré par `npm run referentiel`, jamais modifié à la main.
- Pour ajouter une année ou un parcours : une ligne dans `SOURCES` (`scripts/generer-referentiel.mjs`). Un nouveau parcours a aussi besoin de son bouton dans `index.html`.
- Ne devine jamais la formation d'un relevé : R1.01 existe dans tous les BUT.
- `releveVerifie: false` (GEA) affiche un avertissement. Passe-le à `true` seulement après un contrôle sur de vrais relevés.

## Interface
- Même langage visuel que mon portfolio et que net-toolkit (style GLASSDROP) : page blanche, encre `#1D1D1F`, un seul objet par écran, très grands titres, police Inter partout. Le verre est réservé à ce qui se touche (barre, onglets). Reprends les variables de `css/style.css`.
- Propre à cet outil : la goutte est de l'encre rouge (`--verre`, `--encre-rouge`). Cette encre remplit des vases : la hauteur est une note sur 20, la largeur un coefficient. Aucune autre couleur, sauf l'ambre (à vérifier, à compléter) et le rouge des erreurs.
- Scène « Six notes, une seule moyenne » : coefficients officiels de l'UE3.1 et notes inventées. Si tu changes une note, change-la dans `index.html` et `css/style.css` (partie 6), et recalcule la moyenne (13,32, soit `.666` sur 20).
- Animations dans `js/scene.js`, `js/commandes.js` et `js/mouvement.js`, sans aucun calcul du simulateur, et toujours coupées par `prefers-reduced-motion`. Sans script, la page reste lisible. Aucune image `data:` ni style en ligne : la CSP ne change pas.
- Tout est en français.
- L'app doit être utilisable sur téléphone, et accessible : labels, navigation au clavier, contraste suffisant.

## Git
- Ne fais ni commit ni push : je m'en occupe.
- Propose-moi un message au format Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `ci:`).
