# Architecture de solution — modèle de réponse (pré-positionnement + répartition)

Deux livrables distincts, tous deux construits sur `sim/firesim/` existant (47/47 tests) :
**(A)** pré-positionnement saisonnier des moyens mobiles, **(B)** recommandation de
répartition (dispatch) en temps réel au départ de feu.

## A. Pré-positionnement saisonnier

### Flux de données
`sim/firesim/coverage.py` contient déjà l'outil de placement (`candidate_nodes`,
`cover_sets`, `greedy_cover`, `mip_cover` via OR-Tools CP-SAT, orchestrés par
`analyze()`). Il optimise aujourd'hui la couverture par rapport à un poids de
risque statique : `risk_weights(fuel_codes)` = `ros0` de `fuel.py` (vitesse de
propagation de base par type de végétation, recalibrée sur 69 feux).

Proposition : ne pas construire de nouvelle infrastructure, remplacer seulement
l'entrée de poids de `analyze()` :

1. **Aujourd'hui** : poids = `ros0` statique (risque intrinsèque du combustible,
   indépendant de la saison).
2. **Cible** : poids = `ros0` × signal de danger saisonnier (indice proxy en
   cours de conception, chantier `proxy-index`) × facteur de sécheresse satellite
   (une fois sourcé, chantier `scope-satellite`). Les trois facteurs sont
   multiplicatifs et vivent au même grain spatial que les cellules combustibles
   déjà utilisées par `coverage.py` (pas de nouveau référentiel géographique à
   créer).
3. `greedy_cover`/`mip_cover` tournent ensuite sans modification : ils
   consomment un vecteur de poids, pas une formule — le point d'intégration
   est unique et déjà testé (écart glouton/MIP ≤ 0,3 pt, cf. `docs/coverage.md`).
4. Sortie : positions des k unités mobiles pour T = 20 min, exportées comme
   aujourd'hui vers `web/public/data/coverage.json` pour la carte.

### Cadence
Calcul **avant saison** (et rafraîchi si l'indice de sécheresse évolue
sensiblement en cours de saison) — pas un recalcul temps réel. Le modèle de
`coverage.py` suppose déjà que les moyens pré-positionnés restent disponibles
sur la zone ; un repositionnement quotidien n'est pas réaliste
opérationnellement et sortirait du périmètre.

## B. Répartition temps réel (dispatch)

### Recommandation : heuristique en v1, RL en piste de recherche (pas en v1)

**Décision : on ne livre pas PPO en v1.** On livre une heuristique
d'engagement (dérivée de `baselines.heuristique_web`, déjà implémentée et
testée) couplée au Dijkstra multi-sources de `coverage.py`/`env.py` pour le
temps de trajet par caserne.

Justification, sans détour :

- `docs/rl-env.md` est explicite : MaskablePPO à 10 000 pas, 3 graines,
  s'entraîne sans erreur et dépasse `nearest`/`heuristique_web`/`random`, mais
  **ne bat pas `send_all`** (610 ha) sur les 3 graines. Conclusion du document
  source lui-même : « aucune conclusion d'apprentissage ne peut en être
  tirée ». Livrer une politique qui n'a pas démontré de supériorité sur une
  règle triviale serait indéfendable devant le SDIS.
- Le simulateur sous-jacent (récompense, coût par moyen = 2 ha, rayon de
  suppression de 300 m) est qualifié d'« hypothèse libre » sans source réelle
  — entraîner et *shipper* une politique optimisée sur une fonction de coût
  arbitraire inverserait l'ordre des risques : on optimiserait pour le mauvais
  problème.
- Une recommandation de répartition doit être **explicable** à un chef de
  colonne : « 2/4/6 CCF selon la surface prévue à +60 min » (logique de
  `heuristique_web`, elle-même héritée de `web/src/sim.js`) est auditable et
  déjà au contact du métier. Un réseau de politique ne l'est pas.
- Coût d'opportunité : l'heuristique est déjà écrite et testée ; l'investissement
  supplémentaire pour rendre PPO fiable (calibrer la suppression, redéfinir la
  récompense sur des coûts réels, ré-entraîner, revalider) n'est pas justifié
  avant que les blocages de calibration (ci-dessous) soient levés.

**Piste de recherche conservée, pas abandonnée** : garder `env.py`/PPO comme
benchmark interne, à ré-évaluer seulement après calibration de la suppression
et définition d'un coût réel par moyen engagé. Condition de promotion en v2 :
battre `send_all` de façon stable sur plusieurs graines *et* sur le monde réel
(pas seulement synthétique).

## Alternatives considérées et rejetées

**Partie A (pré-positionnement)**
1. Nouveau modèle de placement ML construit de zéro — rejeté : `coverage.py`
   résout déjà le problème (OR-Tools CP-SAT, ≤ 0,3 pt de l'optimum), le
   reconstruire serait redondant.
2. Pondération uniquement sur l'historique des feux passés (sans signal
   saisonnier) — rejeté : ne répond pas à la demande explicite de
   pré-positionnement *piloté par la prévision de danger* de la saison à
   venir.
3. Ré-optimisation continue en cours de saison — rejeté : `coverage.py`
   suppose des moyens pré-positionnés stables ; un repositionnement
   permanent de flotte n'est pas opérationnellement réaliste et sort du
   périmètre du besoin exprimé (pré-saison).

**Partie B (dispatch)**
1. PPO/RL comme moteur de recommandation v1 — rejeté : ne bat pas `send_all`,
   non explicable, entraîné sur une fonction de récompense non calibrée
   (cf. `docs/rl-env.md`).
2. Règles ad hoc écrites indépendamment de `baselines.py` — rejeté :
   `heuristique_web` existe déjà, testée, alignée sur `web/src/sim.js` ; la
   réécrire dupliquerait du travail déjà validé par l'équipe.
3. `send_all` (envoyer tout le disponible) comme politique livrée — rejeté
   malgré son score bas en surface brûlée simulée : le coût par moyen (2 ha)
   est reconnu arbitraire, et une politique qui recommande toujours
   l'engagement maximal n'est pas une recommandation différenciée exploitable
   par un COS. Conservé uniquement comme borne de référence basse dans les
   benchmarks.

## Dépendances et risques

| Dépendance | Propriétaire | Sévérité | Impact si non livrée |
|---|---|---|---|
| Indice proxy de danger saisonnier | `proxy-index` | **Élevée** | Partie A perd son seul signal saisonnier ; le pondérateur de `analyze()` retombe sur `ros0` statique, c'est-à-dire aucune capacité nouvelle par rapport à l'optimiseur de couverture déjà existant. |
| Sourcing satellite (sécheresse) | `scope-satellite` | Moyenne | Dégrade la finesse du poids saisonnier mais n'est pas bloquant : `ros0` × indice proxy seul donne déjà un signal v1 exploitable. |
| Effectifs/disponibilité des CCF par caserne | `issue-finance-staffing` | **Élevée** | Les deux parties (A et B) supposent un nombre de moyens disponibles par station ; OSM ne porte pas les effectifs réels (déjà signalé non vérifié dans `docs/coverage.md`). Un mauvais compte change matériellement les deux recommandations (positions ET répartition). |
| Conflits de doctrine tactique (4/28 règles contradictoires) | `issue-tactics-equipment` | Moyenne | Le dispatch recommande *quel* moyen envoyer, pas la tactique une fois sur place, donc l'impact direct sur B est limité ; mais pour la cohérence du narratif (une recommandation qui contredirait la doctrine affichée côté UI nuirait à la crédibilité globale du modèle). |
| Calibration du simulateur (écart de surface ×4, récompense `env.py` arbitraire) | `issue-coverage-calib` | Moyenne, risque de fond | N'empêche pas de livrer la v1 heuristique (elle ne dépend pas de la récompense RL), mais limite la confiance dans tout chiffre de performance comparatif tant que `spread.py`/`env.py` ne sont pas mieux calibrés. Condition bloquante pour promouvoir PPO au-delà du statut de benchmark interne.
