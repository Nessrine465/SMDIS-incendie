# Environnement RL de dispatch (`sim/firesim/env.py`)

Environnement Gymnasium `FireDispatchEnv` au-dessus de `spread.simulate`. **Tout est une hypothèse de simulateur, non vérifiée** : le modèle de propagation n'est pas calibré, et la capacité de suppression ci-dessous n'a aucune source.

## Conception
- **Épisode** : allumage aléatoire (cellule combustible), vent 5-40 km/h, direction aléatoire, humidité 4-14 %. Horizon 240 min, une décision toutes les 10 min.
- **Propagation par morceaux** : `simulate` est rappelé à chaque pas avec, comme allumage, les cellules encore en feu, et `suppress` = lignes d'arrêt + cellules éteintes. Approximation : une cellule ré-allumée brûle jusqu'à la fin du pas (légère surestimation de la propagation). `spread.py` n'est pas modifié.
- **Trajet** : Dijkstra par caserne sur le graphe routier (mis en cache), vitesses CCF de `web/src/equipment.js` (route 55, secondaire 44, piste 20 km/h) + 5 min de départ. Point d'engagement = nœud routier le plus proche de l'allumage. Seuls les CCF sont modélisés ; un moyen engagé ne revient pas.
- **Suppression (hypothèse libre)** : à chaque pas, chaque CCF arrivé traite un disque de rayon 300 m autour de la cellule en feu la plus proche de son point d'engagement : feu éteint dans le disque, cellules non brûlées bloquées (cumulatif). Deux moyens ne visent pas la même zone.
- **Observation** : vecteur de taille 11 + 3K (vent, direction sin/cos, humidité, position/combustible/altitude de l'allumage, temps, ha brûlés, moyens engagés, puis par station parmi les K=4 plus proches : durée de trajet, CCF dispo, validité).
- **Action** : `MultiDiscrete([4]*K)` = 0-3 CCF depuis chacune des K stations les plus proches. `env.action_masks()` (plat, format MaskablePPO) interdit d'envoyer plus que le disponible ; une action invalide est écrêtée.
- **Récompense** : -(ha brûlés supplémentaires) par pas, - 2 ha par moyen envoyé, - 0,2 ha par minute d'arrivée au-delà de 30 min (valeurs arbitraires).
- **Baselines** (`baselines.py`) : `aucun`, `plus_proche_2` (2 CCF, caserne la plus proche), `heuristique_web` (2/4/6 CCF selon surface prévue à +60 min, règle de `sim.js`, plafonnée au disponible), `aleatoire` (masque respecté), `tout_envoyer`. Toutes décident au pas 0.

## Utilisation
```
cd sim
.venv/bin/python -m pytest tests/test_env.py -q          # ~1 min
.venv/bin/python scripts/eval_baselines.py --n 60 [--ppo-steps 10000 --ppo-seeds 3]
```
Monde réel : `FireDispatchEnv("../web/public/data/world.json")` (1 épisode ~ quelques secondes ; non utilisé pour les tests).

## Résultats (monde synthétique, 60 scénarios graines 1000-1059, hectares brûlés à 240 min)
| politique | moyenne | écart-type | moyens |
|---|---|---|---|
| aucun | 3336 | 2507 | 0 |
| plus_proche_2 | 1348 | 2345 | 2,0 |
| heuristique_web | 924 | 1835 | 3,7 |
| aléatoire | 1163 | 2215 | 3,7 |
| tout_envoyer | 610 | 1635 | 6,8 |
| PPO 10 000 pas (3 graines) | 716 / 860 / 808 | ~1700-1900 | 6,1-6,8 |

Lecture : plus de moyens et plus tôt réduit la surface (dans ce modèle). Le coût par moyen (2 ha) est négligeable devant les surfaces, donc « tout envoyer » domine ; le compromis coût/surface n'est pas réaliste tant que le coût réel n'est pas défini. Les écarts-types sont grands (feux très variables) : les différences entre baselines proches sont à manipuler avec prudence.

**Le PPO est un simple test de fumée** : MaskablePPO, 10 000 pas, 3 graines, il s'entraîne sans erreur et dépasse `plus_proche_2`, `heuristique_web` et `aleatoire`, mais ne bat **pas** `tout_envoyer` (610 ha) sur les 3 graines. Aucune conclusion d'apprentissage ne peut en être tirée.

## Limites
Suppression et vitesses non calibrées ; une seule caserne-cible par épisode (pas de réaffectation, pas de retour de moyens) ; seuls les CCF ; monde synthétique pour les tests.
