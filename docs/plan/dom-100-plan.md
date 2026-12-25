# Le plan de continuation vers 100 % de `dom/`

Ce plan amène l'aire WPT `dom/` à 100 % de ses fichiers de test. Les règles de
test restent celles de §16 ([`07-testing.md`](../07-testing.md)) : la suite est
le test, aucun cas amont n'est modifié, et chaque nombre vient d'un run réel.
La frontière du moteur reste celle de
[`03-architecture.md`](../03-architecture.md) : les API de page vivent dans
`zip-js`, la géométrie dans `zip-engine`/`zip-layout`, et aucun type DOM, CSS
ou layout ne traverse l'API d'intégration.

Le travail touche surtout `zip-js` (évènements, nœuds, `moveBefore`,
`Observable`, `OpaqueRange`, `Document-createEvent`), `zip-style` et
`zip-engine` pour l'animation CSS et la géométrie, `zip-wpt-harness` (actions
du driver et harnais de scrolling), et la trace
(`tests/zip-expectations/`, `docs/conformance/dom.md`, `gaps.md`, les sujets
`zip-js/agents/`). Aucun changement `zip-ffi` ni `zip-shell` n'est prévu.

## État actuel

Baseline enregistrée le 2026-12-22 au pin
`3d7a5a5ccb0373abe7072dab20be08072ac99753` :

- `dom/` : **693 fichiers de test : 582 pass, 105 fail, 5 skip, 1 non exécuté**.
  Reste 111 fichiers (0,3 % de tout le reste de WPT).
- Le fichier d'attentes `tests/zip-expectations/wpt.dom.expectations` porte
  112 lignes `fail` et 124 lignes `skip` (les skips hors périmètre sont des
  documents de support, des workers et des variantes `.sub.*`).
- Répartition des 112 échecs du fichier d'attentes par sous-dossier :

| Groupe | Fichiers en échec | Ce qui manque |
|---|---:|---|
| `dom/nodes/moveBefore/` | 38 | timeline CSS animation/transition, focus, sélection, dialog/popover/fullscreen, shadow/slots, registres, hover, size query, pointeur |
| `dom/events/scrolling/` | 35 | évènements `scroll`/`scrollend`, transactions de roulette, chaînes d'iframes, géométrie de scroll |
| `dom/events/` (hors scrolling) | 14 | dispatch sur éléments désactivés, `invoke` legacy, timestamp, incumbent global, click/pseudo, retargeting souris, activation sur lien éditable |
| `dom/nodes/` (hors moveBefore) | 9 | `createEvent` (95 checks), `cloneNode` base URL, `isEqualNode` XHTML, `querySelectorAll` scope, `Element.remove`, `getElementsByClassName-14` |
| `dom/ranges/tentative/` (`OpaqueRange`) | 9 | géométrie ligne/point, `highlightsFromPoint`, mode interactif |
| `dom/observable/tentative/` | 5 | `idlharness`, 2 tests incumbent, `observable-from` (2 checks), `takeUntil` (2 checks) |
| `dom/nodes/insertion-removing-steps/` | 2 | scripts et meta de style par défaut dans un fragment, iframes |

Note de trace : `docs/conformance/dom.md` contient son en-tête et sa table
répétés quatre fois (artefact d'écriture). La phase 0 le régénère avec
`tests/tools/conformance-pages.py` ; ne pas éditer le fichier à la main.

## Ce que 100 % veut dire

- Un run frais `tests/tools/run-subdir.sh dom` (ou `dom` complet dans le
  harnais) montre **693 fichiers pass, 0 fail** ; le fichier d'attentes ne porte
  plus de ligne `fail` pour un fichier passé.
- Les skips qui restent sont hors périmètre (documents de support, `.worker.js`,
  variantes `.sub.*`) ou impossibles (HTTPS/templating si le harnais ne les
  sert pas). Chacun a une raison précise dans les attentes. Un skip n'est
  jamais compté comme un pass.
- **Plafond honnête possible en phase 0.** `OpaqueRange-*` et une partie de
  `dom/events/scrolling/` demandent une géométrie de layout réelle (rectangles
  de boîtes, ligne et point d'un texte, `scrollTop`/scroll d'éléments, focus et
  sélection). Si la phase 0 montre qu'aucune source de géométrie bornée n'existe
  sans un chantier plus large que ce plan, ces fichiers restent des échecs
  documentés (ligne `fail` motivée + paragraphe dans `gaps.md`) et « 100 % »
  devient le total des fichiers accessibles avec le plafond écrit. Ne jamais
  inventer de coordonnées ni forcer un résultat dans le harnais.

## Décisions, avant tout code

1. **100 % passe par l'API réelle.** Les pages restent en lecture seule. Le
   harnais fournit seulement ce qu'un navigateur fournit : des actions
   d'entrée réellement ciblées, le réseau et le temps virtuel. Aucun cas n'est
   marqué passé par le driver, aucun évènement n'est inventé.
2. **Chaque échec est classé avant correction.** La phase 0 produit un tableau
   cause → fichiers → crate propriétaire. On corrige des causes générales, pas
   des noms de fichiers.
3. **La géométrie vient du layout.** `getBoundingClientRect`, les rectangles de
   ligne et de point, le scroll et `highlightsFromPoint` lisent les boîtes de
   `zip-layout`/`zip-paint` ou style calculé, jamais une valeur codée en dur.
   Un rendu approché qui ignorerait les styles calculés est refusé.
4. **Le temps virtuel reste la seule horloge.** Les animations et transitions
   CSS qui bloquent les fichiers `moveBefore` et `webkit-*` suivent le temps de
   page passé par `Page::render_at` et l'horloge du harnais, pas une horloge
   murale. Ne pas relever une limite de temps du harnais sans mesure.
5. **Les bricks restent propres.** Si un changement de nœud ou de type de nœud
   appartient à `dom-tree`, le modifier dans `third-party/dom-tree`, suite
   html5lib d'abord, et le committer dans le dépôt de la brique. Ne jamais
   copier du code de brique dans une crate du moteur.
6. **Bornes écrites d'avance.** Les nouveaux états par page (sélection, focus,
   scroll, animations CSS, observateurs, listeners) sont des enregistrements
   bornés, sans carte qui grandit sans limite. Mesurer le temps et la mémoire
   des scopes touchés avant et après.

## Phase 0 : baseline frais et triage complet

Aucun changement de comportement. Seulement des faits.

- Vérifier `git status` et ne rien écraser du travail non commité d'autres
  agents. Vérifier Node et `npm ci` dans `zip-js/`.
- Lancer `tests/tools/run-subdir.sh dom` (ou le harnais avec `--details
  --timeout 20 --jobs N`) et enregistrer le run, le temps et la mémoire. Lancer
  `zip-conformance compare --expectations tests/zip-expectations/wpt.dom.expectations
  --results target/wpt.dom.results --complete`.
- Régénérer `docs/conformance/dom.md` avec
  `tests/tools/conformance-pages.py` pour corriger la répétition de l'en-tête,
  et confirmer les 5 skips et le 1 fichier non exécuté du décompte officiel.
- Pour chaque groupe d'échecs, lancer un fichier représentatif avec
  `--details --failures`, lire la première assertion en échec et remplir un
  tableau `cause → fichiers → crate` :
  - `Document-createEvent.https.html` : lister les 95 checks en échec et les
    constructeurs d'évènements manquants.
  - `moveBefore/` : séparer temps CSS, focus, sélection, dialog/popover,
    shadow/slots, registres, hover/size query, pointeur, formulaire.
  - `events/scrolling/` : séparer `scroll`, `scrollend`, transactions de
    roulette, iframes, clavier.
  - `OpaqueRange/` : confirmer la part qui dépend de la géométrie de ligne et
    de point et décider entre réalisation et plafond honnête.
  - `observable/` : lire les 2 checks de `observable-from`, les 2 de
    `takeUntil`, et la cause des timeouts incumbent et de `idlharness`.
  - fichiers `0 tests declared` (`webkit-animation-*`, plusieurs
    `scrolling/*`) : trouver l'API ou l'évènement manquant au chargement.
- Vérifier les deux suites rapides (`url/`, cas html5lib) avant de commencer.
- Porte : baseline reproductible écrit, tableau de causes rempli, plafond
  éventuel décidé.

## Phase 1 : évènements de base (`dom/events/` hors scrolling + `createEvent`)

- `Document-createEvent.https.html` : compléter la table des constructeurs
  d'évènements et leurs membres (les 95 checks en échec) selon l'IDL du pin ;
  `createEvent("TouchEvent")` doit lever `NotSupportedError` comme aujourd'hui
  pour `DOM-createEvent-touchevent.window.js` (3 tests en échec à vérifier).
- `Event-dispatch-on-disabled-elements.html` et
  `EventListener-invoke-legacy.html` : finir le dispatch sur éléments
  désactivés et l'option `invoke` legacy (timeouts).
- `Event-timestamp-high-resolution.https.html` : horodatage haute résolution
  de `Event.timeStamp` cohérent avec l'horloge du realm.
- `EventListener-incumbent-global-1/2.sub.html` : global incumbent du listener
  (l'incumbent existe déjà ; corriger le cas des tests nommés).
- `Event-dispatch-click.html` (4 checks), `event-listener-not-fully-active-navigated.html`
  (2 checks), `click-on-absolute-pseudo.html`, `mouse-event-retarget.html`,
  `no-focus-events-at-clicking-editable-content-in-link.html` : activation,
  ciblage, pseudo-élément absolu, retargeting souris, focus dans un lien
  éditable.
- Porte : ces fichiers passent ou chaque reste porte une cause précise dans le
  tableau de triage ; `dom/events` hors scrolling ne bouge pas en négatif.

## Phase 2 : nœuds et mutations (`dom/nodes/` hors moveBefore)

- `getElementsByClassName-14.htm` (1 check), `Element-remove.html` (1 check),
  `Node-isEqualNode-xhtml.xhtml` (1 timeout), `ParentNode-querySelectorAll-scope-change.html`,
  `Document-cloneNode-about-base-url-relative.window.js`,
  `Document-cloneNode-base-url.window.js`,
  `Document-cloneNode-srcdoc-base-url.window.js`.
- `insertion-removing-steps/Node-appendChild-script-and-default-style-meta-from-fragment.html`
  et `insertion-removing-steps-iframe.window.js` : scripts, meta de style par
  défaut et iframes lors de l'insertion depuis un fragment.
- Si un changement touche un type de nœud ou le parseur : brick `dom-tree`
  d'abord (`cd third-party/dom-tree && cargo test`), puis commit dans la
  brique.
- Porte : les 9 fichiers passent ; le scope `dom/nodes` ne régresse pas.

## Phase 3 : `Observable` (5 fichiers)

- `observable-from.any.js` (46/48) et `observable-takeUntil.any.js` (10/12) :
  corriger les 2 checks restants de chaque fichier (protocoles, annulation,
  raison d'abandon).
- `observable-event-target-incumbent.html` et
  `observable-from-iterable-abort-incumbent.html` : timeouts, corriger le
  realm incumbent des callbacks.
- `idlharness.html` : il déclare 0 test ; vérifier ce que le harnais attend
  (variante `.any.js`/`.window.js` ou IDL) et le faire déclarer ses tests sans
  masquer un manque d'API.
- Porte : les 5 fichiers passent ; `zip-js npm run verify` vert.

## Phase 4 : `moveBefore` (38 fichiers)

- **Temps CSS** (`continue-css-animation-*`, `continue-css-transition-*`,
  `css-animation-commit-styles`, `css-transition-cross-*`,
  `css-transition-to-disconnected-document`, `css-transition-trigger`,
  `stylesheet-no-refetch`, `relevant-mutations`) : porter l'état
  d'animation/transition CSS sur le temps virtuel de page, préserver l'état
  pendant un `moveBefore` et déclencher les bons évènements.
- **Focus** (`fire-focusin-focusout`, `focus-preserve`, `focus-within`,
  `dialog-moveBefore-shadow-root` partiel) : préserver le focus et la
  sélection de focus pendant le déplacement.
- **Sélection, scroll, dialog, popover, fullscreen, display lock**
  (`selection-preserve`, `moveBefore-scroll-offset-preserve`,
  `modal-dialog`, `popover-preserve`, `fullscreen-preserve`,
  `moveBefore-display-lock-preserve`, `nonce`, `preserve-render-blocking-script`) :
  conserver l'état et la pile de couches.
- **Shadow, slots, registre, hover, size query, pointeur, formulaire, image
  map** (`moveBefore-shadow-*`, `moveBefore-parent-slot-changed-detach`,
  `moveBefore-custom-element-registry`, `hover-style-update`,
  `moveBefore-size-query`, `pointer-events`, `form-owner-after-move` (24/28),
  `moveBefore-image-map`, `moveBefore-child-list-selector-invalidation`,
  `moveBefore-first-letter-detach`, `role-updates-after-move`,
  `select-option-optgroup`).
- Porte : les 38 fichiers passent ; les scopes `dom/ranges` et
  `html/interaction/focus` ne régressent pas.

## Phase 5 : évènements de scroll (35 fichiers)

- **Évènements `scroll` et `scrollend`** (`scroll-event-fired-to-*`,
  `scroll-events-fired-once-per-frame-*`, tous les `scrollend-*`) : un modèle
  de scroll par élément et par document, sur le temps virtuel, avec un seul
  évènement par frame et `scrollend` après l'arrêt.
- **Transactions de roulette** (`wheel-event-transactions-*`) : transactions
  d'action du driver, ciblage, changement de cible, retrait, redimensionnement.
- **Iframes et chaînes de cadres** (`iframe-chains`, `scroll-cross-origin-iframes`,
  `scroll-event-fired-to-iframe`, `visibility-hidden-scrolls`,
  `scroll-event-not-fired-on-ancestor-style-change`).
- **Clavier et divers** (`input-text-scroll-event-when-using-arrow-keys`,
  `scrollend-fires-to-text-input`, `scrollend-with-snap-on-fractional-offset`).
- Porte : les 35 fichiers passent ; si une partie dépend du layout réel, le
  plafond honnête est écrit avec la cause exacte.

## Phase 6 : `OpaqueRange` (9 fichiers)

- `OpaqueRange-geometry-basic`, `-multiline`, `-mutations`,
  `-complexity-and-visibility`, `-display-none`, `-interactive-basic`,
  `-interactive-overlap-and-selection`, `-update-event-order`,
  `-highlightsFromPoint` : implémenter la géométrie ligne/point à partir du
  layout, les mises à jour sur mutation, l'ordre des évènements et
  `highlightsFromPoint`.
- Si la phase 0 a établi un plafond (pas de géométrie de texte complète),
  appliquer le plafond honnête : garder les lignes `fail` motivées et écrire
  la limite dans `gaps.md`.
- Porte : les 9 fichiers passent, ou plafond écrit avec une raison par fichier.

## Phase 7 : trace, documentation et vérifications

- Lancer un run frais complet `tests/tools/run-subdir.sh dom`, comparer avec
  `--complete`, retirer des attentes uniquement les fichiers `pass`.
- Régénérer `docs/conformance/dom.md` avec `tests/tools/conformance-pages.py`
  depuis le run frais ; mettre à jour la table globale de
  `docs/conformance/README.md` seulement si le score global bouge. Aucun nombre
  à la main.
- Mettre à jour les documents de sujet qui possèdent les invariants :
  `zip-js/agents/dom.md`, `zip-js/agents/events.md`, `zip-js/agents/ranges.md`,
  `zip-js/agents/frames.md`, `zip-js/agents/style.md`,
  `tests/tools/wpt-harness/AGENTS.md`, et `docs/conformance/gaps.md` pour les
  limites.
- Vérifications : `cargo fmt --all -- --check`,
  `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace`, les deux suites rapides (`url/`, html5lib), le
  compare du scope `dom`, `npm run verify` dans `zip-js/`, et les checks de la
  brique `dom-tree` si elle est touchée.
- Porte : vérifications vertes, aucun fichier sous `tests/wpt` édité, attentes,
  page d'aire, table globale et `gaps.md` cohérents avec le run frais. Commit
  et push selon le flux Git du projet.

## Ordre de travail

| Étape | Porte (avant et après) | Résultat attendu |
|---|---|---|
| 0. Baseline et triage | run `dom`, `compare --complete`, suites rapides | faits et plafond écrits, page régénérée |
| 1. Évènements de base | `createEvent`, `dom/events` hors scroll | 15 fichiers verts |
| 2. Nœuds et mutations | `dom/nodes` hors moveBefore | 11 fichiers verts |
| 3. Observable | 5 fichiers `observable` | 5 fichiers verts |
| 4. `moveBefore` | scope `dom/nodes/moveBefore` | 38 fichiers verts |
| 5. Scroll | scope `dom/events/scrolling` | 35 fichiers verts ou plafond motivé |
| 6. `OpaqueRange` | scope `dom/ranges/tentative` | 9 fichiers verts ou plafond motivé |
| 7. Trace et docs | run `dom` complet, vérifications | attentes, page et docs à jour |

Chaque étape suit le rituel des autres aires : le run filtré avant le
changement est le test en échec (§16), puis les vérifications de la crate
touchée, le run du scope, puis attentes, page d'aire et fichiers de sujet mis à
jour dans le même changement. Les deux suites rapides restent vertes avant
chaque commit.

## Risques

- **La géométrie rapprochée.** `OpaqueRange` et le scroll lisent des positions
  exactes. Une géométrie inventée est un faux pass. Si le layout réel n'est pas
  atteignable dans le plan, écrire le plafond et laisser l'échec dans la trace.
- **La timeline CSS.** `moveBefore` et `webkit-*` dépendent d'un temps virtuel
  commun entre le harnais, le moteur et le style calculé. Une horloge murale
  donne des timeouts ou des passes instables.
- **Les timeouts du harnais.** Beaucoup de fichiers expirent en attendant un
  évènement ou une promesse. Mesurer avant de toucher `TIME_SCALE` ou les
  limites ; corriger la cause (évènement non émis, promesse non résolue).
- **Le périmètre du score.** `dom.md` compte 105 échecs alors que le fichier
  d'attentes porte 112 lignes `fail`. La phase 0 identifie les 7 lignes hors
  périmètre (documents de support exclus par la règle de scope) et le fichier
  non exécuté avant de donner un chiffre.
- **La trace dupliquée.** Régénérer `dom.md` par script ; ne pas éditer les
  nombres à la main.
- **Le travail non commité des autres agents.** Ne stager que les fichiers de
  ce plan.

## Fini quand

- Un run frais `dom/` montre **693 fichiers pass, 0 fail** (ou le total
  accessible avec un plafond honnête motivé pour les fichiers de géométrie),
  et le fichier d'attentes ne porte plus de ligne `fail` pour un fichier passé.
- `docs/conformance/dom.md` est régénéré depuis le run frais et
  `docs/conformance/README.md` est à jour si le score global a bougé.
- Les documents de sujet et `gaps.md` décrivent les invariants et limites
  livrés.
- Les vérifications de l'espace de travail, les deux suites rapides, le compare
  du scope `dom` et `npm run verify` dans `zip-js/` passent ; aucun fichier sous
  `tests/wpt` n'a été édité.

## Hors de ce plan

- Les `.worker.js` et les variantes `.sub.*` (besoin d'un runtime worker ou du
  wrapper de variante du harnais).
- Les fichiers qui demandent HTTPS ou le templating serveur si le harnais ne
  les fournit pas.
- `dom/` n'inclut pas `shadow-dom/`, `domparsing/`, `domxpath/` ni `html/` ;
  leurs plans et attentes restent séparés.
- Une refonte du layout ou de la peinture au-delà de la géométrie nécessaire
  aux phases 5 et 6.
- Un changement d'ABI `zip-ffi`, `zip-shell` ou d'une brique hors `dom-tree`.
