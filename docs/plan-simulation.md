# Plan de la simulation 3D (version de travail du 2 décembre 2026)

Brouillon local, non poussé. Les choix marqués « hypothèse » n'ont pas été validés par l'équipe.

## 1. Objectif final
Un site web avec une **simulation 3D de la Corse-du-Sud** qui sert de vue aérienne omnisciente pour les pompiers : carte, routes et pistes, casernes, points d'eau, moyens (camions, équipes), suivi GPS, et trois modèles d'aide à la décision. Un mode « et si » permet de rejouer une saison ou un feu en changeant un paramètre.

- **Périmètre de la première version : Corse-du-Sud (2A)** (hypothèse : c'est le territoire du client et celui où l'on a l'historique des feux). L'extension à toute la Corse ne doit demander que de relancer l'extraction des données.
- **Ce que la simulation permet, et ne permet pas.** Il n'existe aucune donnée réelle d'intervention : les modèles apprennent le comportement de **notre simulateur**. Ils servent à comparer des stratégies et des scénarios, **pas** à recommander une action opérationnelle. Le site doit le dire.

## 2. Architecture
```
Simulateur Python (source de vérité)
  ├─ propagation du feu (noyau physique, calibré sur les données réelles)
  ├─ graphe routier, unités, points d'eau, détection (tours, drones)
  └─ environnement Gymnasium
          │
   Entraînement (PyTorch, Stable-Baselines3), sur le PC avec RTX 3090
          │
   Politiques exportées en ONNX
          │
Site Three.js : scène 3D, exécute les modèles dans le navigateur (onnxruntime-web)
                ou appelle un petit serveur FastAPI si un modèle est trop lourd
```
Les règles de la simulation vivent à un seul endroit (Python) ; le site affiche et interroge.

## 3. Les modèles

| Modèle | Méthode | Remarque |
|---|---|---|
| **Propagation du feu** | Modèle physique de type Rothermel sur grille (combustible, pente, vent, humidité), paramètres calibrés sur les contours de feux réels et la météo. Substitut neuronal optionnel, entraîné sur les simulations pour la vitesse. | Écrit en opérations tensorielles pour tourner en parallèle sur le GPU. |
| **Dispatch et tactique (RL)** | PPO avec masquage d'actions. État : front de feu, vent, positions et capacités des unités, accès routiers, eau. Actions : envoyer N unités depuis tel endroit, attaquer ou tenir, ouvrir une coupure. Récompense : surface brûlée, enjeux protégés, sécurité des équipes, délai d'arrivée. | Doit battre une base de comparaison (unité la plus proche). Sinon on le dit. |
| **Couverture (placement)** | Optimiseur (OR-Tools ou programme en nombres entiers), éventuellement avec une carte de risque en entrée. | Choix délibéré : le RL n'apporte rien sur un problème combinatoire de placement ; un solveur donne une réponse prouvée. |
| **Carte de risque** | Gradient boosting sur l'historique réel des feux (1990–2024) et la météo. | Ancre la simulation dans les feux réels (où et quand ils démarrent). |
| **Détection** | Règle simple : rayon de détection et délai selon le dispositif (tours de guet, drones, public). | Alimente le « et si » sur la visibilité. |

Chaque modèle entraîné a une **base de comparaison** et une **règle d'arrêt** : s'il ne la bat pas sur plusieurs graines et sur des scénarios non vus, on garde la base et on l'écrit.

## 4. Contrat de données partagé
Tout dans `data/world/` (hors Git si lourd ; chaque fichier a une fiche de provenance).

| Fichier | Contenu |
|---|---|
| `roads.geojson` | segments, classe (route, piste), praticabilité pour camion-citerne |
| `water.geojson` | points d'eau (type, capacité si connue) |
| `stations.geojson` | casernes et centres de secours |
| `heightmap.png` | altitude du terrain |
| `fuel` | type de combustible par cellule (issu de CORINE) |
| `equipment.json` | types de véhicules, équipage, vitesse, capacité d'eau |
| `tactics.json` | règles tactiques sourcées (situation → action) |

Tant que les chiffres réels (effectifs, véhicules du SDIS 2A) ne sont pas trouvés, `equipment.json` contient un **jeu standard documenté**, marqué « non vérifié ».

## 5. Répartition du travail

| Membre | Tâches |
|---|---|
| **Menad Ouassim** | Scène 3D (terrain depuis la carte d'altitude, routes, casernes, eau, camions animés), visualisation du feu, intégration ONNX ou API, interface « et si ». Conception de la récompense, lancement et évaluation des entraînements RL. |
| **Nessrine Bouzrina** | Noyau du simulateur en Python et environnement Gymnasium, graphe routier et calcul d'itinéraires, solveur de couverture OR-Tools, bases de comparaison, tests. |
| **Ahmed Mokni** | Recherche : doctrine tactique pour `tactics.json` (tenir ou attaquer, coupures, brûlage tactique, règles de sécurité), puis moyens du SDIS 2A (sinon jeu standard documenté) pour `equipment.json`. Ces travaux définissent l'espace d'actions et la récompense du RL. Chaque ligne cite sa source. |
| **El Karimi Yassine** | Collecte : routes, pistes, points d'eau et casernes d'OpenStreetMap pour la 2A (requêtes fournies), données d'altitude, correspondance CORINE → combustible avec un tableau de paramètres de propagation par type (maquis, etc.) tiré de sources publiées. Lance les scripts d'expérience fournis et en consigne les résultats. |

Remarque : les tâches d'Ahmed et de Yassine sont de la recherche et de la collecte, avec une source à citer pour chaque ligne. Leurs résultats ne sont pas vérifiés tant qu'ils n'ont pas été relus.

## 6. Calendrier

| Dates | Objectif |
|---|---|
| 2–3 déc. | Contrat de données validé ; collecte (Yassine) et recherche (Ahmed) lancées ; terrain 3D (Menad) ; graphe routier (Nessrine) ; PC d'entraînement installé |
| 4–5 déc. | Routes, casernes et camions sur le terrain 3D ; module de couverture livré ; première version du simulateur de propagation |
| **6 déc.** | **Contrôle de l'enseignant** : Corse-du-Sud en 3D avec routes, casernes, eau et camions roulant sur leurs itinéraires ; documents du pipeline déjà dans le dépôt ; une politique de base (unité la plus proche) tient lieu de RL |
| 7–9 déc. | Propagation intégrée, détection, dispatch avec instructions, entraînement RL, couverture en direct |
| 10–11 déc. | Mode « et si » (effectifs, tours et drones, météo, tactiques), finitions, présentation répétée |

Le risque principal pour le 6 décembre est la scène 3D du terrain et des routes.

## 7. PC d'entraînement (RTX 3090, Ryzen 7, 32 Go)
- Linux natif (ou WSL2) : JAX et Stable-Baselines3 avec CUDA y sont plus simples.
- Accès à distance : serveur SSH et Tailscale (hypothèse : le PC est à côté de Menad, le réglage se fait une fois).
- Un environnement Python figé dans un fichier de dépendances, identique sur tous les postes.
- Le code passe par Git ; les modèles ONNX sont versionnés (Git LFS s'ils sont lourds) ; les journaux d'entraînement restent hors Git.
- Le goulot d'un entraînement RL est le simulateur, pas le réseau : la propagation est donc écrite en tenseurs pour tourner sur le GPU. Grille visée : cellules d'environ 100 m.

## 8. Ce qui reste non vérifié
- Les effectifs et véhicules réels du SDIS 2A.
- La qualité de la calibration de la propagation (à mesurer sur les contours de feux réels).
- Si le RL bat la base de comparaison (à mesurer).
- Les règles tactiques : issues de la recherche d'Ahmed, à relire avant usage.
