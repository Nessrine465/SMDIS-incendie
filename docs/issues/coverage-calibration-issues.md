# Problèmes saillants — couverture & calibration

Sources : `sim/coverage_report.json`, `sim/calibration_result.json`, `docs/coverage.md`, `docs/calibration.md`. Chiffres bruts, non arrondis à la hausse.

## 1. Près de la moitié du territoire brûlable est hors du délai de 20 min

**Chiffre.** 51,06 % de la surface brûlable (3 739,6 km²) est atteinte en ≤ 20 min depuis les 31 casernes ; 16,68 % seulement en ≤ 10 min. Au-delà de 45 min, 9,14 % de la surface reste non couverte, concentrée dans 10 clusters allant jusqu'à 76,5 km² (moyenne 69,7 min, max 119,4 min pour le pire, vers 9,3422°E/41,8088°N).
En plus : à 20 min, 5 casernes (Pianottoli-Caldarello, Bonifacio, Azzana, Bastelica, Pila-Canale) sont chacune le **seul** moyen à couvrir 1,3-2,0 % de la surface — leur indisponibilité fait disparaître cette zone de la carte de couverture.

**Visualisation proposée.** Carte isochrone du département : 4 bandes de couleur (0-10, 10-20, 20-30, 30-45, >45 min) sur le fond brûlable, avec les 10 clusters >45 min cerclés en rouge et étiquetés par leur temps moyen/max, et une couche optionnelle superposant en hachuré les 5-8 zones « caserne unique ». Un lecteur non technique voit immédiatement les trous et leur taille sans lire un tableau.

**Classement.** Structurel pour la partie « zéro caserne dans un rayon raisonnable » (relief, densité de casernes — voir §3). Partiellement **fixable par le modèle/l'optimisation** : la section `optimization` du rapport montre que 10 unités mobiles bien placées ajoutent +10,9 pt de surface (et de risque) à 20 min pour un coût connu — c'est un levier opérationnel déjà quantifié, pas une limite du modèle.

## 2. La calibration corrige la taille des feux (x13 → x4 d'erreur) mais pas du tout leur forme

**Chiffre.** Hors-échantillon (69 feux, validation croisée par année) : l'indice de forme Sørensen passe de 0,368 (défaut) à 0,361 (ajusté) — une **baisse non significative** (différence appariée -0,008, IC95 % [-0,033 ; +0,015], 48 % des feux améliorés seulement, essentiellement du bruit). L'erreur de surface, elle, s'améliore nettement : |log10(rapport)| passe de 1,12 (facteur ~13) à 0,61 (facteur ~4), et la part des feux simulés à moins d'un facteur 2 de la surface réelle passe de 5,8 % à 34,8 % — ce qui veut dire que **65 % des feux restent mal dimensionnés (>2x) même après calibration**.

**Visualisation proposée.** Deux panneaux côte à côte : (a) un petit multiple de 4-6 feux réels avec leur empreinte réelle (contour noir) superposée à l'empreinte simulée par défaut et à l'empreinte ajustée (deux teintes), montrant que la forme simulée ne « colle » pas mieux après ajustement ; (b) une barre avant/après à deux séries — Sørensen (0,368 vs 0,361, quasi plates) et frac_area_within_x2 (5,8 % vs 34,8 %, qui bondit) — pour que le contraste « la taille s'arrange, la forme non » soit visuellement évident en un coup d'œil.

**Classement.** **Fixable par le modèle**, pas par la donnée ni par un nouveau calibrage de mêmes paramètres : `docs/calibration.md` le dit explicitement — pas de sautes de feu, pas de dépendance horaire, formes trop régulières (exponentielles) ; recalibrer les 7 multiplicateurs ne peut pas corriger une erreur structurelle de la physique du modèle. La composante surface, elle, est **partiellement fixable par la donnée** : la durée de propagation n'est pas mesurée (a priori lognormal, médiane 6 h) et confond l'estimation de `ros0` — de vraies données d'intervention (SDIS/PROMETHEE, heure de maîtrise) sépareraient vitesse et durée.

## 3. Le plafond de 90,9 % à 45 min peut refléter le nombre de casernes, pas une faiblesse du modèle de trajet

**Chiffre.** Même à 45 min, 9,14 % de la surface reste hors délai, et le temps médian de trajet est de 19,7 min pour l'ensemble du département. Le rapport ne modélise ni le temps de mobilisation, ni le relief sur la vitesse hors route, ni la capacité d'engagement simultané — donc même ce chiffre optimiste a un plafond.

**Visualisation proposée.** Un simple compteur/jauge « surface couverte » à 4 seuils (10/20/30/45 min) avec, en annotation, la courbe de gain marginal de l'optimisation (57,7 % → 62,0 % → 67,4 % de surface pour 5 → 10 → 20 unités mobiles supplémentaires) pour montrer que chaque point gagné coûte de plus en plus d'unités — rendement décroissant.

**Classement.** **Structurel / non réparable par ce projet** : 31 casernes fixes sur un territoire montagneux de 3 740 km² posent un plancher géométrique au nombre de casernes et à la topologie du réseau routier ; le modèle (Dijkstra multi-sources, vitesses OSM) n'est pas en cause ici. Le seul levier actionnable dans le projet est l'optimisation du **placement** de moyens mobiles additionnels, déjà chiffrée dans `sim/coverage_report.json` (`optimization.runs`).

---

**Pour le non-technicien pressé : le chiffre le plus parlant est le #2** — un modèle qui, même après calibration sur 69 feux réels, place encore 65 % des surfaces simulées à plus du double (ou moins de la moitié) de la taille réelle, et dont la forme ne s'améliore pas du tout.
