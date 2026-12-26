// Ce qui se touche : boutons souples, loupe des semestres, sauts dans la page.
// app.js fait le travail ; ce fichier ne fait que réagir à ce qu'il a déjà affiché.
import { calme, ressort, toutPlacer } from './mouvement.js';

/* ==================== 1. Boutons ==================== */
// Le fond (dessiné en CSS) est attiré par la souris et s'écrase sous la pression, comme une matière souple.
// Rien à préparer dans le HTML : les boutons créés plus tard par app.js en profitent aussi.

const matieres = new WeakMap();
let courant = null;

function matiere(bouton) {
  if (!matieres.has(bouton)) {
    matieres.set(bouton, {
      appui: false,
      x: 0,
      y: 0,
      ressort: ressort([0, 0, 1], 380, 17, ([x, y, e]) => {
        bouton.style.setProperty('--bx', `${x.toFixed(2)}px`);
        bouton.style.setProperty('--by', `${y.toFixed(2)}px`);
        bouton.style.setProperty('--be', e.toFixed(4));
      }, 0.002),
    });
  }
  return matieres.get(bouton);
}

function viser(m, dessus) {
  m.ressort.vers(dessus || m.appui ? [m.x * 0.1, m.y * 0.2, m.appui ? 0.94 : 1.025] : [0, 0, 1]);
}

function suivre(e, bouton) {
  const r = bouton.getBoundingClientRect();
  const m = matiere(bouton);
  m.x = e.clientX - r.left - r.width / 2;
  m.y = e.clientY - r.top - r.height / 2;
  bouton.style.setProperty('--x', `${(e.clientX - r.left).toFixed(1)}px`);
  bouton.style.setProperty('--y', `${(e.clientY - r.top).toFixed(1)}px`);
  return m;
}

function quitter() {
  if (!courant) return;
  const m = matiere(courant);
  m.appui = false;
  viser(m, false);
  courant = null;
}

// Le bouton sous le pointeur, s'il est utilisable.
const boutonSous = (e) => e.target.closest?.('.btn:not(:disabled)') ?? null;

if (!calme) {
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const bouton = courant && matiere(courant).appui ? courant : boutonSous(e);
    if (bouton !== courant) quitter();
    if (!bouton) return;
    courant = bouton;
    viser(suivre(e, bouton), true);
  }, { passive: true });
  document.addEventListener('pointerdown', (e) => {
    const bouton = boutonSous(e);
    if (!bouton) return;
    courant = bouton;
    const m = suivre(e, bouton);
    m.appui = true;
    viser(m, true);
  }, { passive: true });
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, quitter, { passive: true });
  document.documentElement.addEventListener('pointerleave', quitter);
}

/* ==================== 2. La loupe des onglets ==================== */
// Elle porte une seconde copie des mots, un peu agrandie quand elle passe dessus. Ses deux bords ont des raideurs
// différentes : celui qui mène va plus vite, elle s'étire comme une goutte puis se rassemble.

const reglette = document.querySelector('.tabs');
const onglets = [...reglette.querySelectorAll('.tab')];
const loupe = document.createElement('div');
const copie = document.createElement('div');
loupe.className = 'loupe';
loupe.setAttribute('aria-hidden', 'true');
copie.className = 'loupe-mots';
for (const onglet of onglets) {
  const mot = document.createElement('span');
  const interieur = document.createElement('i');
  interieur.className = 'loupe-mot';
  for (const noeud of onglet.childNodes) interieur.append(noeud.cloneNode(true));
  mot.append(interieur);
  copie.append(mot);
}
loupe.append(copie);
reglette.append(loupe);
reglette.classList.add('a-loupe');

let gauchePrecedente = 0;
const bords = ressort([0, 0, 100], 300, 27, ([g, d, z]) => {
  const largeur = Math.max(0, d - g);
  loupe.style.width = `${largeur.toFixed(2)}px`;
  loupe.style.transform = `translateX(${g.toFixed(2)}px)`;
  copie.style.transformOrigin = `${(g + largeur / 2).toFixed(2)}px 50%`;
  copie.style.transform = `translateX(${(-g).toFixed(2)}px) scale(${(z / 100).toFixed(4)})`;
});

function placerLoupe(onglet, grossie, direct) {
  const g = onglet.offsetLeft;
  const raideurs = g > gauchePrecedente ? [190, 430, 260] : [430, 190, 260];
  bords.vers([g, g + onglet.offsetWidth, grossie ? 112 : 100], { direct, raideurs });
  gauchePrecedente = g;
}

const ongletOuvert = () => onglets.find((o) => o.getAttribute('aria-selected') === 'true');

function mesurerLoupe() {
  // La copie des mots prend exactement les places des vrais onglets.
  [...copie.children].forEach((mot, i) => {
    mot.style.width = `${onglets[i].offsetWidth}px`;
  });
  copie.style.marginLeft = `${onglets[0].offsetLeft}px`;
  placerLoupe(ongletOuvert(), false, true);
}

mesurerLoupe();
window.addEventListener('resize', mesurerLoupe, { passive: true });
document.fonts.ready.then(mesurerLoupe);
// app.js change aria-selected : la loupe suit, quelle que soit la façon dont l'onglet a changé (clic, flèches, bouton).
new MutationObserver(() => placerLoupe(ongletOuvert(), false, false)).observe(reglette, { subtree: true, attributeFilter: ['aria-selected'] });
for (const onglet of onglets) {
  onglet.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse') placerLoupe(onglet, true, false);
  });
}
reglette.addEventListener('pointerleave', () => placerLoupe(ongletOuvert(), false, false));

/* ==================== 3. Sauts dans la page ==================== */
// Liens internes (data-vers). L'adresse de la page n'est ni lue ni modifiée.

function aller(cible) {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const haut = cible.id === 'accueil' ? 0 : cible.getBoundingClientRect().top + window.scrollY;
  // On arrive sur le titre de la section, pas sur le blanc qui le précède.
  const marge = cible.id === 'accueil' ? 0 : parseFloat(getComputedStyle(cible).paddingTop) - 104;
  const y = Math.max(0, Math.min(max, haut + marge));
  const ecart = y - window.scrollY;

  function poser() {
    window.scrollTo({ top: y, behavior: 'instant' });
    toutPlacer();
  }

  if (calme) poser();
  else if (!document.startViewTransition || Math.abs(ecart) < window.innerHeight * 0.7) window.scrollTo({ top: y, behavior: 'smooth' });
  else {
    const racine = document.documentElement;
    racine.dataset.saut = ecart > 0 ? 'bas' : 'haut';
    const fini = () => delete racine.dataset.saut;
    const transition = document.startViewTransition(poser);
    transition.ready.catch(() => {});
    transition.finished.then(fini, fini);
  }
  // Le clavier et les lecteurs d'écran repartent de la section atteinte.
  cible.tabIndex = -1;
  cible.focus({ preventScroll: true });
}

document.addEventListener('click', (e) => {
  const lien = e.target.closest('a[data-vers]');
  if (!lien || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  aller(document.getElementById(lien.dataset.vers));
});
