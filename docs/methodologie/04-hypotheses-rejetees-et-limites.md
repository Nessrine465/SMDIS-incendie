# Hypothèses rejetées, KPI bloqués et limites connues

Ce document recense ce qui a été **testé puis écarté**, ce qui **ne peut pas être mesuré aujourd’hui**, et les **limites** qui pèsent sur les résultats présentés. Il existe pour une raison simple : un résultat n’est crédible que si l’on montre aussi ce qui n’a pas tenu.

Règle appliquée à tout le projet : **une sortie de notre propre simulateur n’est jamais une preuve**. Seules les données fournies et les sources vérifiées le sont. Le simulateur sert à la démonstration, toujours étiquetée comme telle.

---

## 1. Hypothèses testées et rejetées

### 1.1 Plus de feux simultanés → surface brûlée plus grande

| | |
|---|---|
| **Hypothèse** | Les jours où plusieurs feux éclatent en même temps, chaque feu brûle davantage (concurrence pour les moyens). |
| **Données** | Points d’éclosion DFCI 1990–2024 : 13 191 enregistrements bruts, 12 574 feux uniques après le nettoyage commun (`sim/firesim/fires_clean.py`, 617 doublons retirés), 5 051 jours de feu distincts (date nettoyée). |
| **Méthode** | Feux regroupés selon le nombre de feux le même jour (1, 2, 3, 4+), puis bootstrap de la différence de surface moyenne. |
| **Résultat** | Hausse monotone de la surface moyenne : 0,49 → 0,95 → 1,10 → 6,87 ha. Écart 1 feu contre 4+ : **+6,38 ha, IC 95 % [3,80 ; 9,56]**. Écart 1 contre 2+ : +3,99 ha, IC 95 % [2,33 ; 5,92]. |
| **Pourquoi rejetée** | Confusion par la saison : **82,2 %** des feux des jours à 4+ feux ont lieu de juin à septembre, contre **43,9 %** pour les jours à un seul feu. Les feux plus grands peuvent simplement refléter une météo plus sévère. Aucune météo journalière antérieure à 2024 ne permettait de contrôler cet effet. |
| **Preuve** | `dashboard/data/hypotheses-rejetees/raw_kpi_coordination_impact.json` |

Le constat descriptif reste valable et sert ailleurs : 56 % des jours de feu comptent au moins 2 feux simultanés.

### 1.2 Feu dans la portée de la vigie → surface brûlée plus petite

| | |
|---|---|
| **Hypothèse** | Les feux situés dans le champ visuel de la vigie connue sont détectés plus tôt et brûlent moins. |
| **Données** | Une seule vigie documentée (lat 41,63917, lon 8,960428, `world.json`). Portées de 13,4 km (mauvaise visibilité) et 20,6 km (bonne visibilité) d’après Rego & Catry (2006), reprises dans `dashboard/data/raw_kpi_visibility.json`. 1 632 feux dans le rayon de 13,4 km. |
| **Méthode** | Bootstrap de la différence de surface moyenne entre feux dans la portée et hors portée. |
| **Résultat** | **+1,74 ha, IC 95 % [−2,88 ; 8,03]** : non significatif. L’effet va même dans le sens inverse : 5,33 ha de moyenne dans la portée contre 3,59 ha au-delà de 20,6 km. |
| **Pourquoi rejetée** | L’intervalle de confiance contient zéro. Les 3 plus grands feux du groupe (3 221, 2 655 et 1 201 ha) représentent 81,3 % de sa surface brûlée. Avec une seule vigie, le résultat n’est pas généralisable. |
| **Preuve** | `dashboard/data/hypotheses-rejetees/raw_kpi_vigie_range_impact.json` |

### 1.3 Politique de dispatch simulée AVANT/APRÈS → « X % de surface évitée »

| | |
|---|---|
| **Hypothèse** | Notre politique d’engagement (`heuristique_web` : 2, 4 ou 6 CCF selon la surface prévue à +60 min) réduit la surface brûlée par rapport à la pratique de référence (`plus_proche_2` : 2 CCF depuis la caserne la plus proche). |
| **Données (version 1)** | 60 scénarios **synthétiques** (graines 1000–1059, horizon 240 min, `world.synthetic.json`). |
| **Méthode** | Comparaison appariée (même ignition et même météo pour les deux politiques), bootstrap de 5 000 tirages. |
| **Résultat (v1)** | **−46,5 % de surface brûlée, IC 95 % [1,4 % ; 73,4 %]**, soit 59,9 ha évités en moyenne (IC [0,8 ; 175,6]). 54 scénarios à égalité, 6 améliorés, 0 dégradé. Gain maximal : 3 187,4 ha sur un seul scénario. |
| **Données (version 2)** | 69 **feux réels** de 50 à 5 000 ha (DDTM 2A, 1990–2024) : ignition, date et vent réels (station la plus proche), terrain, routes et casernes réels, physique calibrée. |
| **Résultat (v2)** | **−44,4 %, IC 95 % [0,7 % ; 69,2 %]**, soit 22,7 ha évités en moyenne (IC [0,2 ; 67,0]). 65 feux à égalité, 4 améliorés, 0 dégradé. Gain maximal : 1 504 ha. |
| **Pourquoi rejetée** | **Pas pour une raison statistique.** Même avec des entrées réelles, c’est notre simulateur qui produit le résultat : notre modèle se donne raison. Règle fixée par l’équipe le 2026-12-10 : ne pas utiliser nos données de simulation comme preuve. Autre limite : dans toutes les politiques, le feu est connu instantanément à t = 0, sans délai de détection. |
| **Preuve** | v1 : `dashboard/build_kpis.py`, fonction `build_dispatch_baselines()` (conservée pour la simulation, plus appelée par le tableau de bord). v2 : `dashboard/real_fire_dispatch_eval.py` → `dashboard/data/raw_kpi_real_fire_dispatch.json`. |

Ces deux scripts restent dans le dépôt : ils servent à la **démonstration de simulation** (avant/après en 3D), présentée explicitement comme une simulation.

### 1.4 Expérience naturelle « OPENDFCI2A »

- **Hypothèse :** la valeur `OPENDFCI2A` du champ `SOURCE` marque l’arrivée d’un nouveau système opérationnel, dont on pourrait mesurer l’effet avant/après.
- **Résultat :** il s’agit d’un artefact de provenance des données (283 feux en 2022, 12 en 2023, 0 en 2024), pas d’un système opérationnel. Le champ `SOURCE` change de répartition selon la décennie pour des raisons de saisie (`docs/modele-cible/04-donnees-concurrentes.md`).
- **Statut :** rejetée.

### 1.5 Expérience naturelle « NexSIS 18-112 »

- **Hypothèse :** la mise en service de NexSIS (plateforme nationale d’appels d’urgence et de géolocalisation, au CTA-CODIS de Corse-du-Sud vers décembre 2023) permet un avant/après.
- **Résultat :** une seule saison de feux après sa mise en service. Une forte baisse séculaire de la surface moyenne par feu (4,79 ha sur 1990–2005, 1,58 ha sur 2012–2024) écraserait tout signal sur un an.
- **Statut :** rejetée pour l’instant. À reprendre après plusieurs saisons.

### 1.6 Citation externe « Lourenço et al. 2021 »

- **Hypothèse :** une étude publiée mesure l’effet d’un outil d’aide à la décision sur la surface brûlée.
- **Vérification :** Lourenço et al. (2021), *ISPRS International Journal of Geo-Information* 10(8):497, doi:10.3390/ijgi10080497. L’article cite le taux de réussite général de l’attaque initiale au Portugal comme contexte, **sans mesurer d’effet avant/après d’un outil**.
- **Statut :** citation écartée. Aucune source externe crédible trouvée pour un chiffre du type « avec X, la surface baisse de Y % ».

### 1.7 Satellites (NASA FIRMS) comme mesure de la durée ou du délai de détection

- **Hypothèse :** la première détection satellite (MODIS/VIIRS) donne une approximation du délai de détection ou de la durée du feu.
- **Résultat :** trois vérifications indépendantes l’excluent.
  - Le feu corse médian fait 0,33 ha et 61 % font moins de 1 ha, bien en dessous de la taille détectable de manière fiable.
  - Les satellites en orbite polaire passent à intervalles espacés : la « première détection » mesure surtout l’heure du passage, pas la vitesse réelle de détection.
- **Référence :** `docs/audit/satellite-sources-scoping.md`.
- **Statut :** rejetée.

### 1.8 Bases mondiales de propagation des feux

- **Hypothèse :** le Global Fire Atlas, le jeu Dryad « day-of-burning » ou le Canadian Fire Spread Dataset fourniraient des durées ou des croissances de feux.
- **Résultat :** toutes appliquent une taille minimale (21 à 400 ha), qui exclut presque tous les feux corses (médiane 0,33 ha).
- **Statut :** rejetée, même impasse que FIRMS.

### 1.9 Corrélation finances (S15, OFGL) et résultats des feux

- **Résultat :** corrélation fallacieuse, confondue avec la tendance calendaire. Avec n = 14 années, l’échantillon est trop petit.
- **Statut :** rejetée.

### 1.10 Champ `CAUSE` pour analyser les causes et l’interface habitat-forêt

- **Résultat :** 51 codes numériques, 61 % de valeurs manquantes et aucune nomenclature disponible.
- **Statut :** bloqué, en cohérence avec une décision antérieure du projet.

### 1.11 Statistique « 58,6 km d’erreur de localisation » (retirée)

- **Contexte :** l’indicateur de fiabilité de localisation croise, pour 1 376 feux réels (après nettoyage commun), le point d’éclosion déclaré (`L_DFCI_DEPART_FEUX`) avec le contour final (`N_DFCI_CONTOUR_FEUX`).
  - 68,2 % des points tombent dans leur propre feu.
  - 27,9 % tombent hors de leur feu.
  - 3,9 % n’ont aucune correspondance à moins de 300 m.
- **Problème :** la distance de 58,6 km annoncée pour le groupe sans correspondance venait d’un **artefact de jointure**. Deux feux sans rapport étaient appariés uniquement parce qu’ils avaient la même date. Un contrôle indépendant a trouvé un cas encore plus grand (75,4 km) du même défaut.
- **Décision :** distance supprimée. Les trois pourcentages, recalculés indépendamment (à environ 1 point près), sont conservés.

---


### 1.12 Corrections apportées lors de la régénération (2026-12-10)

La réécriture des scripts générateurs et le passage au nettoyage commun ont révélé des erreurs dans les fichiers d’origine :

- **Doublons d’identifiants.** Les fichiers d’origine indiquaient que les identifiants `ID_DDT2A` répétés l’étaient « 2 à 5 fois ». En réalité, 172 identifiants apparaissent sur 2 à 162 lignes brutes chacun (816 lignes). La phrase est corrigée dans `raw_kpi_visibility.json`.
- **Écart moyen de la vigie.** La valeur 1,701 ha du fichier d’origine n’était pas l’écart observé (5,346 − 3,600 = 1,746 ha). Le fichier régénéré, sur la base nettoyée, donne 1,741 ha.
- **Deux définitions du jour de feu.** Un calcul groupait les feux par `AN_FEU`/`MOIS_FEU`/`JOUR_FEU`, un autre par `DATE_FEU` (10 enregistrements divergent). Une seule définition est retenue partout : la date nettoyée.
- **Dédoublonnage hétérogène.** Chaque calcul dédoublonnait à sa façon (12 547 feux sur le seul `ID_DDT2A`). Le plan documenté (`docs/issues/fires-cleaning-plan.md`) est maintenant appliqué partout via `sim/firesim/fires_clean.py` : 12 574 feux. Aucune conclusion ne change de signe ni de significativité.
- **Fiabilité de localisation.** Avec la règle de survie du plan, 4 feux perdent leur point apparié, car le doublon conservé est situé ailleurs : 5808-2008 (Appietto), 3120-2009 (Calcatoggio), 12060-2017 (Vero), 4450-2007 (Appietto). Un feu d’Ajaccio (5526, 2015-08-31) est désormais séparé en deux car ses heures diffèrent. Résultat : 68,4 / 28,1 / 3,6 % (1 375 feux) → 68,2 / 27,9 / 3,9 % (1 376 feux).

## 2. KPI bloqués (non mesurables aujourd’hui)

### 2.1 Durée totale du feu (éclosion → maîtrise)

- **Constat :** aucune source du projet ne contient d’heure de fin ou de maîtrise. Vérifié directement sur les fichiers `.dbf` bruts (`N_DFCI_CONTOUR_FEUX_1990-2024_S_02A`, `L_DFCI_DEPART_FEUX_1990-2024_P_02A`).
  - Champs disponibles : `DATE_FEU`, `HEURE_FEU`, `AN_FEU`, `MOIS_FEU`, `JOUR_FEU`, `SURFACE`, `CAUSE`, `SOURCE`, `PROMETHEE`, `ID_DDT2A`.
  - Seule l’éclosion est enregistrée.
  - La durée utilisée par le simulateur est une hypothèse a priori (loi lognormale, médiane 6 h), pas une mesure (`docs/calibration.md`).
- **Alternative écartée :** BDIFF. Elle n’offre pas de fichier téléchargeable, demande un compte personnel, s’arrête en 2022 et ne descend qu’à la commune et à l’année, pas au feu (`sources/fiches/S05-bdiff.md`).
- **Piste :** demander l’accès à la base Prométhée elle-même, qui contient les heures d’intervention, et non à son export.

### 2.2 Objectif B : seuil de danger déclenchant le dispositif renforcé

- **Constat :** le niveau de danger officiel n’existe que depuis le 2024-06-03. Il n’y a donc qu’**une saison commune** avec les feux : 119 jours, dont **3 jours au niveau 3**.
- **Pourquoi bloqué :** on ne peut ni ajuster ni valider un seuil sur n = 3.
- **Piste :** construire un indice proxy de danger sur 34 à 35 saisons (1990–2024), vérifier son classement sur 2024, puis seulement caler un seuil (`docs/kpi-solution/kpi-objective-b.md`). Les fichiers météo journaliers S08 sont bien disponibles localement sous `FIRE_FORCE_DATA`, dossier `raw/index_weather/`, contrairement à ce qu’indiquait une note antérieure.

### 2.3 Objectif 4 : répartir les effectifs et véhicules là où ils comptent

- **Constat :** `web/public/data/equipment.json` contient `casernes: null` et `flotte: []` pour le SDIS 2A. Aucun inventaire de casernes ni de véhicules n’est connu.
- **Réponse partielle :** la Chambre régionale des comptes de Corse indique **199 sapeurs-pompiers professionnels et 979 volontaires, répartis dans 21 centres d’incendie et de secours**, au 31 décembre 2017. Le chiffre est réel, daté et citable, mais il a 8 ans et ne compte pas les véhicules.
- **Effectifs contradictoires, non réconciliés :**
  - 1 581 : total SPP + SPV en 2024 ;
  - 125 : SPP seuls en 2023 ;
  - 214 : composante SPP des 1 581 ;
  - 208 : presse 2025, sans source.

  L’écart ressemble à un changement de méthode de comptage, sans confirmation.
- **Piste :** demander directement au SIS 2A le SDACR, l’ODOFDF ou le rapport d’activité.

---

## 3. Limites connues et dépendances

### 3.1 Limites des résultats

1. **Calibration : la taille est corrigée, pas la forme.**
   - L’erreur de surface passe d’environ ×13 à environ ×4.
   - L’indice de Sørensen reste plat (0,368 → 0,361), avec un intervalle de confiance qui contient zéro.
   - Conséquence : seules les recommandations fondées sur l’ampleur (combien d’unités envoyer) sont défendables, pas celles qui dépendent de la direction ou de la forme du feu.
2. **Les temps de trajet sont théoriques, pas observés.**
   - « À moins de 20 min » se calcule de la caserne au point déclaré sur le réseau routier réel, avec des vitesses fixées (55 km/h pour une route, 44 km/h pour une route secondaire, 20 km/h pour une piste).
   - Aucune heure réelle de départ ni d’arrivée n’existe dans les données.
3. **Biais de déclaration dans les zones isolées.**
   - 48,94 % du territoire (1 830 km²) est à plus de 20 min d’un centre, mais seulement environ 20 % des feux historiques y ont éclaté.
   - Cela peut refléter moins de témoins et moins de déclarations dans ces zones, pas seulement un risque plus faible.
4. **Le simulateur ignore la détection.**
   - Aucun délai de détection ni position de patrouille n’est modélisé : le feu est connu à t = 0.
   - Toute démonstration avant/après devra présenter le délai de détection comme une **hypothèse réglable et étiquetée**, jamais comme un chiffre mesuré.

### 3.2 Reproductibilité

5. **Dépendance externe à un dossier de données hors dépôt** (chemin codé en dur : résolu le 2026-12-10).
   - Les données brutes des feux (S01–S03), de la météo (S06/S08) et du couvert végétal se trouvent dans un dossier voisin, hors du dépôt.
   - Les chemins sont définis une seule fois dans `sim/firesim/paths.py`. Sur une autre machine, il suffit de définir `FIRE_FORCE_DATA` vers ce dossier `data/` (le chemin absolu codé en dur dans `calibrate.py` a été supprimé).
6. **Sept fichiers intermédiaires sans script générateur** (résolu le 2026-12-10).
   - Fichiers concernés : `raw_kpi_escalation`, `raw_kpi_visibility`, `raw_kpi_strategy`, `raw_kpi_response`, `raw_kpi_response_map` (dans `dashboard/data/`), plus les deux fichiers de `dashboard/data/hypotheses-rejetees/`.
   - Les scripts d’origine n’avaient pas été conservés. Ils sont réécrits dans `dashboard/scripts/gen_*.py` (lancés par `run_all.py`) et lisent tous les feux via `sim/firesim/fires_clean.py`.
   - Limites restantes : les graines aléatoires des deux bootstraps archivés n’avaient pas été consignées, donc leurs IC régénérés diffèrent d’environ 0,05 ha (conclusion inchangée) ; deux textes d’explication de `raw_kpi_strategy.json`, rédigés à la main, sont recopiés tels quels.
7. **Pipeline partiellement non exécutable** (résolu le 2026-12-10).
   - Avant : `build_station_crosswalk.py` lisait `data/raw/`, absent du dépôt, et le script de construction de `dim_territory.csv` manquait.
   - `pipeline/weather/build_station_crosswalk.py` lit maintenant `data/world-raw/` et les fichiers météo externes via `sim/firesim/paths.py` ; sa sortie (252 stations, dont 104 en Corse-du-Sud) est identique à la version versionnée.
   - `pipeline/territory/build_dim_territory.py` a été restauré (avec une correction de boucle infinie) ; la dimension compte désormais 254 lignes (3 communes absorbées ajoutées) et ses 7 tests passent (voir `03-pipeline-et-nettoyage.md`).

### 3.3 Règles dupliquées entre `web/` et `sim/` (résolu le 2026-12-10)

8. **Nombre d’unités engagées** (2 CCF, 4 si ≥ 100 ha, 6 si ≥ 300 ha) et 9. **vitesses routières** (55 / 44 / 20 km/h) étaient écrits deux fois, en JavaScript et en Python. Ils sont maintenant lus depuis une source unique, `web/src/dispatch_rules.json`, par `web/src/equipment.js`, `web/src/sim.js`, `sim/firesim/coverage.py` et `sim/firesim/baselines.py`. Un test de non-régression dans chaque langage fige les valeurs.

### 3.4 Dépendances du projet

| Dépendance | Responsable | Sévérité | Impact |
|---|---|---|---|
| Indice proxy de danger saisonnier | proxy-index | Élevée | Le prépositionnement (Objectif A, volet saisonnier) retombe sur le risque statique (`ros0`), sans signal saisonnier. |
| Données satellite (sécheresse) | scope-satellite | Moyenne | Dégrade la finesse du poids saisonnier, sans bloquer. |
| Effectifs et flotte réels par caserne | issue-finance-staffing | Élevée | `casernes=null`, `flotte=[]` : bloque le prépositionnement et toute recommandation de répartition des moyens (Objectif 4). |
| Conflits de doctrine tactique (4 règles exclues sur 28) | issue-tactics-equipment | Moyenne | Pas d’impact direct sur le dispatch (quel moyen envoyer), mais une incohérence avec l’affichage de la doctrine nuirait à la crédibilité. |
| Calibration du simulateur (forme) | issue-coverage-calib | Moyenne (risque de fond) | N’empêche pas la v1 heuristique, mais interdit de faire passer la politique d’apprentissage par renforcement (PPO) au-delà du statut de référence interne. |

Sur l’apprentissage par renforcement : la politique PPO testée (`docs/rl-env.md`) fait mieux que `plus_proche_2`, `heuristique_web` et une politique aléatoire, mais ne bat pas « tout envoyer » sur 3 graines. Elle reste une référence interne de recherche, non livrée en v1 (`docs/kpi-solution/solution-architecture.md`).
