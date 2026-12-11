# Couverture en temps de trajet et placement de moyens mobiles

**Avertissement.** Il s'agit d'un modèle fondé sur des vitesses *supposées* et sur un jeu de moyens par défaut *non vérifié* (OpenStreetMap ne contient pas les effectifs). Les résultats ne constituent pas une recommandation opérationnelle.

Code : `sim/firesim/coverage.py` ; script : `sim/scripts/coverage_report.py` ; tests : `sim/tests/test_coverage.py` ; export web : `web/public/data/coverage.json` (rapport complet : `sim/coverage_report.json`).

## Méthode

1. **Graphe routier** (≈ 55 000 noeuds) non orienté ; poids = longueur / vitesse du CCF : route 55 km/h, secondaire 0,8 x route (44), piste 20 (cf. `web/src/equipment.js`).
2. **Dijkstra multi-sources** (`scipy.sparse.csgraph`) depuis les 31 casernes : temps minimal vers chaque noeud.
3. **Cellules combustibles** (combustible > 0 et dans le département, 3 740 km²) : temps = min sur les 6 noeuds les plus proches de (temps routier + distance / 5 km/h) ; le 5 km/h est une jambe hors route à pied, hypothèse.
4. **Métriques** : part de la surface atteignable en 10/20/30/45 min ; clusters (composantes connexes) de cellules à plus de 45 min ; fragilité = surface couverte à T min par *une seule* caserne.
5. **Optimisation** : pour k unités mobiles, choisir parmi 2 178 candidats (un noeud routier du département par bloc de 6x6 cellules, soit ~1,2 km) les positions maximisant la surface (ou le risque) couverte en T = 20 min en plus des casernes existantes. Modèle de couverture maximale résolu avec OR-Tools CP-SAT (cellules échantillonnées 1 sur 2, soit 23 367 cellules), comparé à un glouton. Le risque est une proxy : `ros0` du combustible (`fuel.py`, valeurs non vérifiées).

## Résultats (monde réel, CCF)

| Délai | 10 min | 20 min | 30 min | 45 min |
|---|---|---|---|---|
| Surface combustible atteinte | 16,7 % | 51,1 % | 75,7 % | 90,9 % |

Temps médian : 19,7 min. Aucune cellule inatteignable.

**Zones les moins couvertes (> 45 min)** : (lon, lat) = (9,342 ; 41,809) 77 km², moyenne 70 min ; (8,983 ; 42,195) 70 km², 60 min ; (9,208 ; 41,879) 54 km², 65 min ; (8,803 ; 42,313) 23 km² ; (9,121 ; 42,040) 21 km² ; (8,591 ; 42,360) 20 km², 79 min.

**Fragilité (seule caserne à couvrir en 20 min)** : Pianottoli-Caldarello 75 km² (2,0 %), Bonifacio 73 km², Base forestière d'Azzana 62 km², Bastelica 50 km², Pila-Canale 50 km². À 30 min : Azzana 61 km², Bonifacio 55, Pianottoli 53.

**Optimisation à 20 min** (couverture de départ : 51,1 % de la surface, 46,2 % pondérée par le risque) :

| k unités | surface (obj. risque) | risque couvert | glouton (surface) | MIP (obj. surface) |
|---|---|---|---|---|
| 5 | 57,7 % (+6,7 pt) | 53,8 % | 57,7 % | 58,3 % |
| 10 | 62,0 % (+10,9 pt) | 58,1 % | 62,0 % | 62,3 % |
| 20 | 67,4 % (+16,3 pt) | 64,0 % | 67,4 % | 68,3 % |

Le glouton est quasi aussi bon que le MIP exact (écart ≤ 0,3 pt) : le problème est presque sous-modulaire et bien conditionné. Les positions suggérées (k = 20, objectif risque) sont dans `coverage.json`.

## Limites

- Vitesses, effectifs et jambe hors route supposés ; pas de relief, de trafic, de saison, de temps de départ/mobilisation ni de capacité d'engagement simultané.
- Les temps hors route ne dépendent pas de la pente ni du combustible ; un 5 km/h en ligne droite est optimiste en maquis dense.
- Candidats restreints à des noeuds routiers sous-échantillonnés (pas de recherche fine) ; objectif évalué sur 1 cellule sur 2 (écart < 0,2 pt avec le calcul complet pour la base).
- Le risque `ros0` est une proxy grossière (pas de vent, d'enjeux, de population, de fréquence historique).
- Les déplacements de moyens mobiles supposent qu'ils peuvent être pré-positionnés dans la zone et rester disponibles.
- Le raster exporté (1 cellule sur 4, minutes entières plafonnées à 180, -1 = hors zone combustible) est volontairement grossier.
