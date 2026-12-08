# Issues — dimension territoire (S10/S11) pour un modèle de pré-positionnement

Portée : effet de la dimension territoire (telle que documentée dans `README.md` et
`sources/fiches/S10-insee-cog.md`) sur un modèle de pré-positionnement des ressources
(casernes, véhicules). Les fichiers bruts et de staging sous-jacents étaient absents en local
(voir §3) ; cette note travaillait donc uniquement à partir des chiffres déjà documentés,
sans en inventer de nouveaux. **Mise à jour 2026-12-10** : le builder et les sorties de
staging ont été restaurés (voir §3), les chiffres ci-dessous ont été revérifiés.

## 1. Granularité commune : probablement trop grossière pour le pré-positionnement

La dimension documentée porte la clé au niveau commune : 124 communes actuelles pour la
Corse-du-Sud, 254 lignes historisées (type 2 ; 251 avant la restauration du builder le
2026-12-10, voir §3), table de correspondance 127 lignes (124 `20xxx` → `2Axxx` + 3 fusions),
131 événements (`events.csv`). C'est la bonne granularité pour agréger
des statistiques administratives ou joindre un historique de feux à un référentiel
stable — mais un modèle de **pré-positionnement de casernes/véhicules** raisonne en
temps de trajet et en zones de couverture, pas en limites communales :

- Une commune rurale de Corse-du-Sud peut couvrir une superficie bien supérieure à la
  zone effectivement couverte par une seule caserne ; une grande commune peut être à
  cheval sur plusieurs zones d'intervention, et une caserne peut couvrir plusieurs
  petites communes. La fiche S10 ne documente aucune sous-découpe infra-communale
  (hameaux, lieux-dits, massifs) qui permettrait de distinguer ces cas.
- Le centroïde ou le code commune d'un feu ne dit rien sur la distance réelle à la
  caserne la plus proche, ni sur le temps de trajet (relief, routes) — deux informations
  pourtant centrales pour positionner un camion. Rien dans S10/S11, tel que documenté,
  n'apporte un réseau routier ou des temps de trajet.
- Conséquence pratique : un modèle qui utilise la commune comme unité spatiale pour
  recommander où stationner un véhicule sous-estimera systématiquement la variance
  intra-commune (un feu au bord opposé de la commune par rapport à la caserne de
  référence) et pourra sur-agréger des communes dont la forme est très étirée ou
  montagneuse — fréquentes en Corse-du-Sud.
- **Verdict : la commune est une unité d'identification et de jointure utile, mais
  insuffisante comme unité spatiale de décision pour le pré-positionnement.** Il faut au
  minimum croiser avec les géométries S11 (polygones IGN) pour calculer des distances
  ou des zones de desserte, plutôt que de traiter chaque commune comme un point/une
  zone homogène. Si un découpage plus fin existe en amont (ex. zones d'intervention du
  SDIS), ce n'est documenté nulle part dans S10/S11 — à vérifier auprès du SDIS.

## 2. Mouvements de communes et bascule 1976 : risque de mauvaise jointure avec les feux

La fiche S10 documente explicitement :
- 131 événements de mouvement (`events.csv`) — fusions, scissions, changements de
  département, etc.
- Une bascule de code département en 1976 : avant 1976 les communes de Corse-du-Sud
  portaient un code `20xxx` (département unique de Corse) ; depuis 1976, `2Axxx`
  (Corse-du-Sud) / `2Bxxx` (Haute-Corse).
- La dimension type 2 encode ceci avec deux lignes par commune actuelle (une période
  avant 1976, une depuis), et `crosswalk.csv` fournit les 124 correspondances
  `20xxx` → `2Axxx`.

Les feux couvrent 1973–2024 (surfaces en m² 1973–1980, en hectares 1981–2024, par le
README). Il y a donc des feux dans la base **antérieurs à 1976**, qui ont nécessairement
été enregistrés — ou pourraient être ré-enregistrés dans une source croisée — avec un
code commune en `20xxx`.

**Exemple concret de mauvaise jointure :** un feu de 1974 enregistré avec le code commune
`20004` (ancien code, avant la scission du département 20). Si le pipeline de jointure
fait une jointure naïve sur le code commune actuel (`2Axxx`) sans passer par
`crosswalk.csv`, ce feu de 1974 :
- soit ne trouve aucune correspondance et est silencieusement exclu de toute analyse
  spatiale (perte de données, biais vers les feux récents dans les séries historiques) ;
- soit, pire, si un autre processus a par erreur réutilisé un ancien code `20xxx` pour
  une commune différente de celle intentée (risque réel vu qu'un seul département `20`
  a été scindé en deux droits de codes `2A`/`2B`), le feu se retrouve rattaché à la
  **mauvaise commune actuelle**, et donc à la mauvaise zone de couverture dans le modèle
  de pré-positionnement — fausant silencieusement l'historique de risque utilisé pour
  décider où renforcer la présence de véhicules.

Toute jointure feux↔territoire doit donc explicitement passer par `crosswalk.csv` pour
les enregistrements antérieurs à 1976, et aussi tenir compte des 131 événements plus
larges (fusions de communes, etc.) qui peuvent affecter des feux à toute date, pas
seulement autour de 1976. Rien dans le README ou la fiche S10 n'indique qu'un test
valide spécifiquement la jointure feux↔territoire (les 7 tests, voir
`pipeline/territory/test_dim_territory.py`, valident uniquement la cohérence interne de
la dimension et sa correspondance avec S11 — pas son usage en aval avec les données de
feux).

## 3. Non vérifiable / non reproductible en l'état — **résolu le 2026-12-10**

> **Résolu le 2026-12-10.** `pipeline/territory/build_dim_territory.py` a été restauré depuis
> `project-fire-force/pipeline/territory/` (avec une garde contre les cycles de codes INSEE,
> le script d'origine bouclant sans fin sur les données actuelles). Il régénère
> `data/staging/territory/{dim_territory,crosswalk,events}.csv` : 254 lignes, 127
> correspondances, 131 événements. Les 254 lignes incluent trois communes absorbées
> (Tivolaggio → Propriano en 1974 ; Poggio-di-Tallano et Sant'Andréa-di-Tallano →
> Sainte-Lucie-de-Tallano en 1965). Le géojson lu est `data/world-raw/communes_2A.geojson`
> (plus de `data/raw/`). `pipeline/territory/test_dim_territory.py` : 7 tests, tous OK.
> Voir `docs/methodologie/03-pipeline-et-nettoyage.md`. Le texte ci-dessous est conservé
> pour l'historique.

Les fichiers sources et intermédiaires nécessaires pour vérifier tout ce qui précède
sont absents de l'environnement local :
- `data/raw/territory/` — absent (devrait contenir les fichiers INSEE/IGN bruts,
  notamment `communes_2A.geojson` utilisé par `test_dim_territory.py`).
- `data/staging/territory/` — absent (devrait contenir `dim_territory.csv`,
  `crosswalk.csv`, `events.csv`).

Conséquences :
- `pipeline/territory/test_dim_territory.py` ne peut pas être exécuté ici : ses 6 tests
  (unicité de `territory_key`, non-chevauchement des périodes, contiguïté des périodes,
  une seule version courante par commune, correspondance communes courantes = S11,
  présence des anciens codes dans la dimension) ne peuvent pas être relancés pour
  confirmer les chiffres du README (251 lignes, 124 correspondances, 131 événements).
- Tous les chiffres cités dans cette note (124, 251, 131, etc.) sont donc des
  **affirmations documentées, non des faits vérifiés localement**. Il est possible que
  ces fichiers existent ailleurs (poste de l'auteur, stockage externe) et aient
  simplement été omis de cette copie du projet — mais en l'état, cette brique du
  pipeline n'est pas reproductible ici.
- **C'est un problème en soi, indépendant du contenu** : un modèle de pré-positionnement
  qui s'appuierait sur cette dimension territoire ne peut pas être audité, re-testé, ni
  reconstruit à partir de ce dépôt tel qu'il est livré. Avant toute utilisation en
  production ou toute revue externe, il faut soit livrer `data/raw/territory/` et
  `data/staging/territory/`, soit livrer le script `build_dim_territory.py` (référencé
  dans la fiche S10) avec des instructions de régénération complètes et vérifiables.

## Résumé des actions recommandées

1. Ne pas utiliser le code commune seul comme proxy de zone de couverture pour le
   pré-positionnement ; croiser avec la géométrie S11 pour des distances/zones réelles,
   et clarifier avec le SDIS s'il existe un découpage en zones d'intervention plus fin.
2. Ajouter un test explicite de jointure feux↔territoire couvrant la période
   pré-1976 (codes `20xxx`) en plus des 7 tests existants, qui ne testent que la
   dimension elle-même.
3. ~~Restaurer ou régénérer `data/raw/territory/` et `data/staging/territory/` (ou
   documenter précisément comment les reconstruire) avant de considérer cette brique
   comme fiable pour un usage en aval.~~ **Résolu le 2026-12-10** : builder restauré,
   sorties régénérées, 7 tests OK (voir §3).
