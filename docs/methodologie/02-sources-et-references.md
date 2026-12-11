# Sources et références

Ce document est la référence unique de **toutes les sources** que le projet utilise ou a examinées : données brutes, données dérivées, documents officiels et littérature. Chaque URL est soit recopiée telle qu'elle figure dans un fichier du projet, soit ajoutée après vérification en ligne : celles-ci portent la mention « vérifiée le 2026-12-10 » avec ce qui a été contrôlé. Quand aucune URL n'a été consignée, la mention « URL non consignée » le signale : aucune adresse n'est reconstituée de mémoire.

Fichiers d'origine de ces informations :
- fiches d'identité : `sources/fiches/S*.md` ;
- annexe : `docs/modele-cible/05-annexe-sources.md` ;
- inventaire initial des liens data.gouv.fr, hors dépôt ;
- provenance des données du monde réel : `data/world-raw/PROVENANCE.md` ;
- recherches documentaires, hors dépôt ;
- audits : `docs/audit/*`, `docs/issues/*`.

Légende des statuts :
- **Utilisée** : la source alimente du code ou un indicateur du tableau de bord.
- **Retenue, non branchée** : la source a été examinée et gardée, mais aucun code actuel ne la lit.
- **Écartée** : la source a été rejetée, pour la raison indiquée.

---

## A. Sources de données (S01 à S19)

### Vue d'ensemble

| ID | Source | Producteur | Licence | Statut |
|---|---|---|---|---|
| S01 | Départs de feu 1973–1989 | DDTM 2A | Licence Ouverte 2.0 | Retenue (historique) |
| S02 | Départs de feu 1990–2024 | DDTM 2A | Licence Ouverte 2.0 | **Utilisée, référence des feux** |
| S03 | Contours de feux 1949–2024 | DDTM 2A | Licence Ouverte 2.0 | **Utilisée** (calibration, KPI 1) |
| S04 | Lieux-dits associés aux départs | DDTM 2A | Licence Ouverte 2.0 | Écartée |
| S05 | BDIFF | Ministère de l'Agriculture | Licence Ouverte 2.0 | Écartée |
| S06 | Archives de la Météo des forêts | Météo-France | Licence Ouverte 2.0 | Retenue (Objectif B, bloqué) |
| S07 | API Météo des forêts | Météo-France | non vérifiée | Écartée |
| S08 | Climatologie de base quotidienne | Météo-France | Licence Ouverte 2.0 | **Utilisée** (vent de calibration) |
| S09 | Indice IFM/FWI horaire | non consigné | non consignée | Écartée |
| S10 | Code officiel géographique (COG) | INSEE | Licence Ouverte | Retenue (dimension territoire) |
| S11 | ADMIN EXPRESS | IGN | Licence Ouverte 2.0 | **Utilisée** (masque du département) |
| S12 | CORINE Land Cover / BD Forêt | MTE / IGN | Licence Ouverte / Licence Ouverte 2.0 | **BD Forêt utilisée** (combustible), CORINE non branchée |
| S13 | Grille DFCI 2 × 2 km | DDTM 2A | Licence Ouverte 2.0 | Écartée |
| S14 | Zones d'aléa des PPRN | DDTM 2A | Licence Ouverte 2.0 | Écartée |
| S15 | Comptes des SDIS 2012–2025 | OFGL | Licence Ouverte 2.0 | Retenue (budget) ; corrélation rejetée |
| S16 | Populations légales | INSEE | https://www.insee.fr/fr/statistiques/7728806 (millésime 2021, vérifiée le 2026-12-10) | Écartée (population déjà dans S11) |
| S17 | Débroussaillement | IGN | Licence Ouverte 2.0 | Écartée |
| S19 | Portails Prométhée et OpenDFCI 2A | SIS 2A (service DFCI) pour OpenDFCI | https://opendfci.fr/2A (vérifiée le 2026-12-10) ; Prométhée : URL non consignée (non vérifiée) | Écartée (accès sous conditions) |

Il n'existe pas de S18 dans les inventaires du projet.

### S01 · DDTM 2A, départs de feu 1973–1980 et 1981–1989
- **Jeu** : « Données feux de forêt en Corse-du-Sud de 1973 à 2025 ». Fichiers `L_DFCI_DEPART_FEUX_1973-1980_P_02A.dbf` et `L_DFCI_DEPART_FEUX_1981-1989_P_02A.dbf`.
- **URL du catalogue** : https://www.data.gouv.fr/datasets/donnees-feux-de-foret-en-corse-du-sud-de-1973-a-2025-pour-les-departs-de-feux-et-de-1949-a-2025-pour-les-contours-de-feux
- **URL de l'archive téléchargée** : https://atom.geo-ide.developpement-durable.gouv.fr/atomArchive/GetResource?id=fr-120066022-orphan-3c8de232-ebb9-4c11-a19c-e3a0f2b31511&dataType=datasetAggregate (consignée sous `FIRE_FORCE_DATA`, `raw/fire/ddtm2a-feux-1973-2025/PROVENANCE.txt`).
- **Licence** : Licence Ouverte 2.0. Elle est confirmée par les métadonnées XML et par le catalogue (`lov2`).
- **Version** : page du jeu modifiée le 2026-05-27. Copie locale faite le 2026-11-20. Dernière année présente : 2024 ; aucun fichier pour 2025.
- **Chemin local** : sous `FIRE_FORCE_DATA`, dossier `raw/fire/ddtm2a-feux-1973-2025/`.
- **Contenu** : 9 508 lignes.
- **Points d'attention** :
  - Les surfaces de 1973–1980 sont en m². Il faut les diviser par 10 000 pour obtenir des hectares.
  - Les points de 1973–1980 sont placés au centroïde de la commune, pas au lieu réel du départ.
- **Utilisée par** : aucun module actuel. Les KPI utilisent seulement S02.
- **Statut** : retenue pour l'historique des feux (carte et saisonnalité).

### S02 · DDTM 2A, départs de feu 1990–2024 (référence des feux)
- **Jeu** : « Départs de feux de forêt en Corse-du-Sud du 01-01-1990 au 31-12-2024 ». Fichier `L_DFCI_DEPART_FEUX_1990-2024_P_02A`.
- **URL du catalogue** : https://www.data.gouv.fr/datasets/departs-de-feux-de-foret-en-corse-du-sud-du-01-01-1990-au-31-12-2024
- **Licence** : Licence Ouverte 2.0 (`lov2`).
- **Version** : page modifiée le 2025-05-14.
- **Chemin local** : même archive que S01, sous `FIRE_FORCE_DATA`, dossier `raw/fire/ddtm2a-feux-1973-2025/c6bea028-59d1-4f05-b385-d0895dc35cc0/`. Ce chemin est défini dans `sim/firesim/paths.py` (constante `POINTS`) ; il n'est plus codé en dur dans `calibrate.py` (corrigé le 2026-12-10).
- **Contenu** : 13 191 lignes. On compte 12 547 identifiants distincts : un même identifiant peut donc porter plusieurs lignes, et il faut dédupliquer.
- **Qualité** :
  - le champ `CAUSE` est vide ou à 0 pour 61 % des lignes ;
  - la précision de position est d'environ 1 km, car un point issu de Prométhée est placé au centroïde d'un carreau DFCI.
- **Utilisée par** :
  - `sim/firesim/calibrate.py` (`load_fires`) ;
  - `dashboard/build_kpis.py` (`build_kpi_ignition_location`) ;
  - les fichiers `raw_kpi_*.json` du tableau de bord : KPI 1 parties A et B, détection, et histogramme des feux simultanés.
- **Statut** : **utilisée, c'est la référence des feux**.

### S03 · DDTM 2A, contours de feux
- **Jeu** : `N_DFCI_CONTOUR_FEUX_1990-2024_S_02A` (1 380 polygones), auquel s'ajoutent 1981–1989 (47 polygones) et 1949–1980 (61 polygones).
- **URL du catalogue** : https://www.data.gouv.fr/datasets/contours-des-feux-de-forets-en-corse-du-sud-du-01-01-1990-au
- **Licence** : Licence Ouverte 2.0.
- **Version** : modifiée le 2025-05-14.
- **Chemin local** : sous `FIRE_FORCE_DATA`, dossier `raw/fire/ddtm2a-feux-1973-2025/3c53a869-0fb8-4bbd-8f68-f8a390022d94/`. Ce chemin est défini dans `sim/firesim/paths.py` (constante `CONTOURS`), corrigé le 2026-12-10.
- **Utilisée par** :
  - la calibration du simulateur (`sim/calibration_result.json`) ;
  - le KPI de fiabilité de localisation (croisement point déclaré × contour, sur 1 376 feux après nettoyage commun) ;
  - le KPI 1 partie B (escalade malgré la proximité).
- **Statut** : **utilisée**.

### S04 · DDTM 2A, lieux-dits associés aux départs
- **URL** : https://www.data.gouv.fr/datasets/lieux-dits-associes-aux-departs-de-feux-en-corse-du-sud
- **Licence** : Licence Ouverte 2.0.
- **Version** : modifiée le 2023-02-22.
- **Statut** : **écartée**. L'information est déjà portée par le champ `LIEU_DIT` des départs de feu.

### S05 · BDIFF, base de données nationale des incendies de forêt
- **URL** : https://www.data.gouv.fr/datasets/base-de-donnees-sur-les-incendies-de-forets-en-france-bdiff
- **Licence** : Licence Ouverte 2.0 (`lov2`).
- **Couverture** : 2006–2022, selon le catalogue.
- **Chemin local** : sous `FIRE_FORCE_DATA`, dossier `raw/context/bdiff-portal/`. Ce dossier ne contient que les pages d'aide du portail.
- **Statut** : **écartée**, pour trois raisons :
  1. aucune donnée n'est téléchargeable sans un compte nominatif ;
  2. les données s'arrêtent en 2022, donc elles ne recoupent pas S06, qui commence en 2024 ;
  3. la granularité est la commune et l'année : la base ne fournirait pas de durée de feu, même avec un accès.

### S06 · Météo-France, archives de la Météo des forêts
- **URL** : https://www.data.gouv.fr/datasets/archives-de-la-meteo-des-forets
- **Licence** : Licence Ouverte 2.0.
- **Couverture** : 2024-06-03 à 2026-10-05, uniquement pendant les saisons.
- **Fichiers** : `mdf_2024.csv.gz`, `mdf_2025.csv.gz`, `mdf_2026.csv.gz`, plus la présentation PDF `donnees-expertisees-presentation-meteodesforets-20260909.pdf`.
- **Chemin local** : sous `FIRE_FORCE_DATA`, dossier `raw/index_weather/s06_mdf_archives/`.
- **Utilisée par** : l'Objectif B (déclenchement du dispositif renforcé).
- **Statut** : **retenue comme référence du danger, mais l'Objectif B est bloqué**. Une seule saison recoupe les données de feux, et elle ne compte que 3 jours au niveau 3 : c'est trop peu pour fixer ou valider un seuil.

### S07 · API Météo des forêts
- **URL** : https://www.data.gouv.fr/dataservices/api-meteo-des-forets
- **Statut** : **écartée**. Elle ne donne que la prévision en direct, inutile pour une analyse historique.

### S08 · Météo-France, climatologie de base quotidienne (département 20)
- **URL** : https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-quotidiennes
- **Licence** : Licence Ouverte 2.0.
- **Couverture** : de 1950 à 2026-11-19. Il y a 252 postes, dont 104 en Corse-du-Sud.
- **Chemin local** : sous `FIRE_FORCE_DATA`, dossier `raw/index_weather/s08_q20_*/`. Le fichier `Q_20_previous-1950-2024_RR-T-Vent.csv.gz` est défini dans `sim/firesim/paths.py` (constante `WEATHER_GZ`), corrigé le 2026-12-10.
- **Utilisée par** :
  - la calibration, qui en tire le vent du jour des stations proches ;
  - `pipeline/weather/build_station_crosswalk.py`, qui produit la table de correspondance station → commune (`data/staging/weather/station_crosswalk.csv`).
- **Statut** : **utilisée**.
- Correction d'une erreur passée : ces fichiers étaient crus absents à tort. Ils sont bien présents en local (confirmé le 2026-12-09/10).

### S09 · Indice IFM/FWI horaire
- **URL** : https://www.data.gouv.fr/datasets/indice-ifm-fwi-horaire-pour-la-france-et-voisinage
- **Statut** : **écartée**. Le producteur le déclare lui-même « inactif pour le moment ».

### S10 · INSEE, Code officiel géographique
- **URL** : https://www.data.gouv.fr/datasets/code-officiel-geographique-1
- **Licence** : Licence Ouverte (`fr-lo`).
- **Version** : millésime 2026, avec les mouvements de 2025 et 2026.
- **Chemin local** : sous `FIRE_FORCE_DATA`, dossiers `raw/territory/s10-insee-cog-2025/` et `s10-insee-cog-2026/`.
- **Statut** : **retenue comme clé territoire**.
- Le script `pipeline/territory/build_dim_territory.py` a été restauré le 2026-12-10, avec une garde contre les cycles de changements de code (le script d'origine bouclait sans fin sur les données INSEE actuelles). Sa sortie `data/staging/territory/dim_territory.csv` compte désormais 254 lignes (et non 251) : trois communes absorbées sont ajoutées (Tivolaggio → Propriano en 1974 ; Poggio-di-Tallano et Sant'Andréa-di-Tallano → Sainte-Lucie-de-Tallano en 1965). Les 7 tests de `pipeline/territory/test_dim_territory.py` passent.

### S11 · IGN, ADMIN EXPRESS
- **URL** : https://www.data.gouv.fr/datasets/admin-express-admin-express-cog-admin-express-cog-carto-admin-express-
- **Licence** : Licence Ouverte 2.0.
- **Version** : page modifiée le 2026-11-19, extraction WFS du 2026-11-20. Le fichier contient 124 communes.
- **Chemin local** : `data/world-raw/communes_2A.geojson`, copié depuis `FIRE_FORCE_DATA`, dossier `raw/territory/s11-ign-adminexpress-wfs-2a/`.
- **Utilisée par** : `sim/firesim/realworld.py`, qui s'en sert comme masque du département.
- **Statut** : **utilisée**.
- **Fiche obsolète** : la fiche S11 indique le chemin `data/raw/territory/s11-ign-adminexpress-wfs-2a/communes_2A.geojson`, qui n'existe pas dans ce dépôt. Le fichier réel est `data/world-raw/communes_2A.geojson`, et son contenu est identique. Le script `pipeline/weather/build_station_crosswalk.py` lit désormais ce fichier réel (corrigé le 2026-12-10).

### S12 · Occupation du sol : CORINE Land Cover et BD Forêt v2
- **URL CORINE** : https://www.data.gouv.fr/datasets/corine-land-cover-occupation-des-sols-en-france
- **URL BD Forêt** :
  - catalogue : https://www.data.gouv.fr/datasets/bd-foret-r
  - fichier réellement téléchargé : https://data.geopf.fr/telechargement/resource/BDFORET (consigné dans `data/world-raw/PROVENANCE.md`)
- **Licences** : Licence Ouverte (CORINE, `fr-lo`) ; Licence Ouverte 2.0 (BD Forêt, `lov2`).
- **Version BD Forêt** : IGN BD FORÊT v2.0, département 2A, millésime 2017-05-10, couche `FORMATION_VEGETALE`. Téléchargée le 2026-12-07 dans `data/world-raw/bdforet/`.
- **Utilisée par** : `sim/firesim/realworld.py`, qui convertit la végétation en combustible. La correspondance végétation → combustible est une hypothèse, décrite dans `PROVENANCE.md`.
- **Statut** :
  - **BD Forêt est utilisée** (combustible du simulateur, carte de danger) ;
  - CORINE (sous `FIRE_FORCE_DATA`, `raw/context/clc-commune-44/clc44.zip`) n'est branchée à aucun code : c'est un tableau par commune, sans polygones.
- **Fiche obsolète** : la fiche S12 dit « CORINE retenue, BD Forêt illisible ». Ce n'est plus vrai :
  - l'archive tronquée `bdf2a.7z` a été remplacée par un nouveau téléchargement lisible ;
  - c'est BD Forêt que le simulateur utilise.
  La fiche doit être mise à jour.

### S13 · Grille DFCI 2 × 2 km
- **URL** : https://www.data.gouv.fr/datasets/subdivision-du-quadrillage-dfci-2-x-2-km-en-corse-du-sud
- **Statut** : **écartée**. Aucune question ne demande une position plus fine que celle déjà portée par S01 et S02.

### S14 · Zones d'aléa des PPRN
- **URL** : https://www.data.gouv.fr/datasets/zones-daleas-des-pprn-du-departement-de-corse-du-sud
- **Statut** : **écartée**. On ignore si l'aléa feu de forêt y figure, et aucune question n'en dépend.

### S15 · OFGL, comptes des SDIS 2012–2025
- **URL** : https://www.data.gouv.fr/datasets/comptes-des-sdis-2012-2025
- **Licence** : Licence Ouverte 2.0.
- **Version** : modifiée le 2026-08-13 ; exercices 2012 à 2025.
- **Chemin local** : sous `FIRE_FORCE_DATA`, `raw/context/ofgl-sdis/ofgl-base-sdis.csv`, dont 757 lignes concernent la Corse-du-Sud.
- **Statut** : **retenue comme seule source financière**. Elle ne contient ni effectifs, ni véhicules, ni casernes.
- Une corrélation entre les finances et les résultats sur les feux a été testée puis **rejetée** : elle est confondue avec la tendance calendaire, et n = 14 est trop petit.

### S16 · INSEE, populations légales
- **URL** : https://www.insee.fr/fr/statistiques/7728806 (« Téléchargement des fichiers par départements des populations légales en 2021 », vérifiée le 2026-12-10 : page ouverte, titre et millésime contrôlés). Le millésime réellement examiné par le projet n'a pas été consigné.
- **Statut** : **écartée**. La population par commune vient déjà de S11.

### S17 · IGN, débroussaillement
- **URL** : https://www.data.gouv.fr/datasets/debroussaillement
- **Statut** : **écartée**. Aucune question n'en dépend.

### S19 · Portails Prométhée et OpenDFCI 2A
- **URL** : OpenDFCI 2A : https://opendfci.fr/2A (vérifiée le 2026-12-10 : page d'accueil ouverte ; la lettre aux élus n° 18 de la DRAAF Corse, mai 2021, https://draaf.corse.agriculture.gouv.fr/IMG/pdf/lettre_aux_elus_no18_-_mai_2021_-_l_application_open-dfci.pdf, confirme l'adresse et qu'un compte est nécessaire). Prométhée : URL non consignée, non vérifiée (le site promethee.com n'a pas répondu le 2026-12-10).
- **Licence** : non vérifiée.
- **Statut** : **écartée**, car l'accès est sous conditions et leurs données sont déjà reprises dans S01 et S02.
- Piste ouverte : demander l'accès direct à la base Prométhée, qui pourrait contenir une heure de maîtrise du feu. Aucune source publique n'en contient.

---

## B. Données du monde réel du simulateur (`data/world-raw/`)

Tous ces fichiers ont été téléchargés le 2026-12-07. Pour régénérer le monde du simulateur : `sim/.venv/bin/python sim/scripts/build_real_world.py`. Le résultat est écrit dans `web/public/data/world.json`.

| Fichier | Source | URL consignée | Licence | Utilisé par |
|---|---|---|---|---|
| `osm/corse-latest.osm.pbf` | OpenStreetMap, extrait Geofabrik | https://download.geofabrik.de/europe/france/corse-latest.osm.pbf | ODbL | routes, pistes, casernes (31), points d'eau, tours de guet, via `realworld.py` ; temps de trajet (KPI 1 partie A) |
| `altitude/*.tif` | Copernicus DEM GLO-30 (30 m), 4 dalles | https://copernicus-dem-30m.s3.amazonaws.com (base consignée dans le script `taches-membres/el-karimi-yassine/scripts/02_telecharger_altitude.py`, vérifiée le 2026-12-10 : le bucket répond et se liste) | Copernicus, libre | relief du simulateur |
| `bdforet/` | IGN BD FORÊT v2.0, 2A | https://data.geopf.fr/telechargement/resource/BDFORET | Licence Ouverte Etalab | combustible (voir S12) |
| `communes_2A.geojson` | IGN ADMIN EXPRESS | voir S11 | Licence Ouverte Etalab | masque du département |

**Éléments du simulateur qui ne viennent pas de données réelles** (selon `PROVENANCE.md`) :
- les véhicules de chaque caserne : un jeu par défaut de 2 CCF, 1 VLHR et 1 VSAV, et les 31 casernes sur 31 sont marquées `units_assumed: true` ;
- les vitesses des véhicules et le délai de départ de 5 minutes ;
- la praticabilité réelle des pistes.

---

## C. Recherches documentaires sur la doctrine, les moyens et la détection

Ahmed Mokni a mené ces recherches en décembre 2026, avec ouverture de chaque page. Les résultats, hors dépôt, ont été copiés dans `web/public/data/tactics.json` et `equipment.json`. La mention entre parenthèses est l'état du lien constaté lors de la vérification.

### C1. Détection (`detection.json`)
- **Rego, F. C. et Catry, F. X. (2006)**, « Modelling the effects of distance on the probability of fire detection from lookouts », *International Journal of Wildland Fire* 15(2), 197. https://doi.org/10.1071/WF04016 (lien ouvert, résumé lu). Également consignés : https://connectsci.au/wf/article/15/2/197/22901/Modelling-the-effects-of-distance-on-the (ouvert) et https://api.crossref.org/works/10.1071/wf04016 (ouvert).
  - **Ce qu'on en tire** : la portée de détection d'une vigie est de 20,6 km par bonnes conditions et de 13,4 km par mauvaises conditions.
  - **Où c'est utilisé** : KPI 2 (détection, `build_kpis.py`) et l'hypothèse « portée de la vigie », qui a été rejetée ensuite.
  - **Limite** : l'étude porte sur le Portugal, ce n'est pas une mesure faite en Corse.
- Préfecture du Var, dossier de presse « Lancement campagne feux de forêt 2023 » : https://www.var.gouv.fr/contenu/telechargement/29413/198158/file/Dossier de presse Lancement campagne feux de forêt 2023.pdf (ouvert). Document qualitatif : il ne donne ni portée ni délai.
- Corse Net Infos, article sur un drone de la Police nationale à Ajaccio : https://www.corsenetinfos.corsica/Ajaccio-La-Police-nationale-deploie-un-drone-a-Saint-Antoine-pour-renforcer-la-surveillance-contre-les-incendies_a92084.html (ouvert).
- Corse Net Infos, article sur une caméra à IA expérimentée en Corse : https://www.corsenetinfos.corsica/Feux-de-foret-une-camera-dotee-d-IA-experimentee-en-Corse_a84233.html (ouvert). Il donne une portée de 11 km et un délai de 15 s à 3 min, mesurés sur 6 semaines à Ventiseri. C'est de la presse, pas une évaluation scientifique.
- Pyronear : https://pyronear.org (ouvert). Feux de Forêt, article sur Fontainebleau : https://feuxdeforet.fr/2026/05/28/des-pylones-telecoms-transformes-en-vigies-anti-incendie-a-fontainebleau/ (ouvert).
- Gouvernement de la Colombie-Britannique, « How wildfire is detected » : https://www2.gov.bc.ca/gov/content/safety/wildfire-status/wildfire-response/how-wildfire-is-detected (ouvert). Le chiffre de 40 % est une part des feux signalés par le public, pas un délai.
- NASA FIRMS : https://www.earthdata.nasa.gov/data/tools/firms/faq (ouvert) et https://www.earthdata.nasa.gov/data/instruments/viirs/viirs-i-band-375-m-active-fire-data (ouvert).
- EFFIS : https://forest-fire.emergency.copernicus.eu/applications/data-and-services (ouvert).
- Liens inexploitables : https://www.alertwildfire.org/ (la page se charge en JavaScript, aucun contenu lisible) et https://www.corse.gouv.fr/content/download/48141/319203/file/DP%20pr%c3%a9sentation%20dispositif%20feux.pdf (mort, 404).
- Préfecture de Corse-du-Sud, « Feu de forêt » : http://www.corse-du-sud.gouv.fr/contenu/telechargement/11201/71232/file/01_risques_feux_de_foret-3.pdf (ouvert, non utilisé).

### C2. Moyens et effectifs (`equipment.json`)
- **DGSCGC, « Les statistiques des services d'incendie et de secours », édition 2025 (chiffres 2024)** : https://www.faceaurisque.com/wp-content/uploads/2025/12/Statistiques-interventions-Sdis-edition-2025-sur-annee-2024_compressed.pdf (ouvert). Pour la Corse-du-Sud : 17 626 interventions, 214 SPP-SPM, 1 367 SPV.
- **DGSCGC, chiffres 2023** : https://www.faceaurisque.com/wp-content/uploads/2025/03/Stats-SDIS-Chiffres-2023.pdf (ouvert). Pour la Corse-du-Sud : 125 SPP-SPM et 1 344 SPV. **Le passage de 125 à 214 professionnels entre 2023 et 2024 n'est pas expliqué.**
- **Assemblée de Corse, rapport n° 2025/E3/168 (projet d'EPISC)** : https://www.isula.corsica/assemblea/docs/rapports/2025E3168-.pdf (ouvert). Il donne les chiffres des deux SIS réunis et le budget du SIS 2A.
- **Assemblée de Corse, rapport n° 2021/E2/227 et annexes, et annexes du rapport n° 2025/O2/322** :
  - https://www.isula.corsica/assemblea/docs/rapports/2021E2227.pdf
  - https://www.isula.corsica/assemblea/docs/rapports/2021E2227-annexes.pdf
  - https://www.isula.corsica/assemblea/docs/rapports/2025O2322-annexes.pdf

  Les trois liens sont ouverts.
- **Caractéristiques des véhicules (CCF)** :
  - https://www.feuxdeforet.fr/moyens-de-lutte/au-sol/camion-citerne-feux-foret-ccf/
  - https://enasis.fr/pluginfile.php/14909/mod_label/intro/2021%20FDF%201%20V%C3%A9hicules%20de%20lutte%20et%20mat%C3%A9riels%20de%20forestage.pdf
  - https://fr.wikipedia.org/wiki/Camion-citerne_feux_de_for%C3%AAts
  - https://www.techno-science.net/definition/13534.html

  Les quatre liens sont ouverts.
- **Presse** :
  - https://www.corsenetinfos.corsica/SDIS-2A-degradation-de-la-situation-financiere-irregularites-en-matiere-de-respect-du-temps-de-travail-tres-faible_a44031.html (ouvert)
  - https://www.corsenetinfos.corsica/Corse-du-Sud-Presentation-des-nouveaux-vehicules-operationnels_a18776.html (ouvert)
  - https://info.fr/ajaccio-sis-2a-journee-portes-ouvertes-demonstrations-2026-06/ (ouvert, non officiel : environ 208 SPP et 1 015 SPV en 2025, sans document source)
- **Sources non vérifiables** :
  - SPF Magazine n° 1103 : https://www.pompiers.fr/sites/default/files/publications/file/spfmag_ndeg1103decouverte_corse.pdf (mort, 404). Seul l'extrait du moteur de recherche a été lu : 22 CIS, 250 véhicules dont 40 CCF, vers 2017. **Ces chiffres ne sont pas vérifiés.**
  - https://www.sdis2a.fr/ (mort, domaine introuvable).
- **Liens morts des guides nationaux** :
  - https://interieur.gouv.fr/content/download/122895/985765/file/GNR FdF 2020.pdf (404)
  - https://interieur.gouv.fr/content/download/133614/1059040/file/GDO-Feux-Forets-Espaces-Naturels.pdf (404)
  - https://pnrs.ensosp.fr/content/download/40517/668888/file/GTO_FDF_1e edition_2021_BDFE_DGSCGC.pdf (connexion refusée)
  - https://interieur.gouv.fr/content/download/135829/1075709/file/StatsSDIS23BD(3).pdf (404)
  - https://www.interieur.gouv.fr/documentation/etudes-et-statistiques/statistiques-2024-dgscgc.html (403)

### C3. Doctrine tactique (`tactics.json`, 22 règles actives sur 26)
- SDIS 42, « FDF 2 MGO et choix du type d'attaque », 2021 : https://enasis.fr/pluginfile.php/14953/mod_label/intro/2021%20FDF%202%20MGO%20choix%20du%20type%20dattaque.pdf (ouvert)
- SDIS 42, « ODO FOS FDF », mai 2021 : https://enasis.fr/pluginfile.php/14908/mod_label/intro/ODO%20FDF%202021.pdf (ouvert)
- SDIS 42, « FDF 1 », 2021 : https://enasis.fr/pluginfile.php/14909/mod_label/intro/2021%20FDF%201%20Milieu%20forestier%20-%20types%20de%20feu%20-%20proc%C3%A9d%C3%A9s%20dextinction.pdf (ouvert)
- ECASC Valabre, « Chef de groupe FDF 3 v06.1 » (année non vérifiée) : https://enasis.fr/pluginfile.php/14908/mod_label/intro/0%20Guide%20Strategie%20Gale.pdf (ouvert)
- DGSCGC, fiche « Les feux tactiques », juin 2020 : https://www.var.gouv.fr/contenu/telechargement/11258/100751/file/les-feux-tactiques.pdf (ouvert)
- Cemagref, Info DFCI n° 53, novembre 2004 : https://recover.paca.hub.inrae.fr/content/download/4152/39353?version=1 (ouvert)
- Loi n° 2023-580 du 10 juillet 2023 : https://www.occitanie.developpement-durable.gouv.fr/IMG/pdf/loi_20230711_0159_0002_loi2053_580_prev_lutte_incendie-1.pdf (ouvert)
- Préfecture du Var, « Guide des équipements DFCI » (version postérieure à 2010) : https://www.var.gouv.fr/contenu/telechargement/27275/186092/file/guide_complet_dfci.pdf (ouvert)
- Préfecture de l'Ain, « ODO FDF », édition 2023 : https://www.ain.gouv.fr/contenu/telechargement/22737/157407/file/OD%20Feu%20de%20for%C3%AAts.pdf (ouvert)
- Liens consultés mais non cités : Gironde, ministère de l'Intérieur, Légifrance — la plupart morts ou d'accès refusé.

---

## D. Références externes citées dans l'analyse

| Référence | Citation et URL | Où elle est utilisée | Vérification |
|---|---|---|---|
| **Chambre régionale des comptes de Corse**, rapport d'observations définitives « Service départemental d'incendie et de secours de la Corse-du-Sud (SDIS 2A) - Ajaccio », publié le 12/09/2019 | https://www.ccomptes.fr/fr/publications/service-departemental-dincendie-et-de-secours-de-la-corse-du-sud-sdis-2a-ajaccio ; article de presse qui le résume : https://www.corsenetinfos.corsica/SDIS-2A-degradation-de-la-situation-financiere-irregularites-en-matiere-de-respect-du-temps-de-travail-tres-faible_a44031.html (23/09/2019) | 199 SPP, 979 SPV, 21 CIS au 31 décembre 2017. Partie « moyens » du pitch et carte du KPI 1 | Vérifiée le 2026-12-10 : la page de la Cour contient « 199 sapeurs-pompiers professionnels », « 979 sapeurs-pompiers volontaires » (au 31 décembre 2017) et « 21 centres d'incendie et de secours (CIS) » |
| **Rego et Catry (2006)** | https://doi.org/10.1071/WF04016 | Portée des vigies, KPI 2 | Vérifiée : lien ouvert, résumé lu |
| **Lourenço M., Oliveira L. B., Oliveira J. P., Mora A., Oliveira H., Santos R. (2021)**, « An Integrated Decision Support System for Improving Wildfire Suppression Management », *ISPRS International Journal of Geo-Information* 10(8):497 | https://doi.org/10.3390/ijgi10080497 ; https://www.mdpi.com/2220-9964/10/8/497 (auteurs et titre vérifiée le 2026-12-10) | Candidat pour un effet « avant/après » d'un outil d'aide à la décision | Vérifiée par lecture : l'article ne mesure pas d'effet d'un outil d'aide à la décision, il cite seulement un taux d'attaque initiale portugais. **Rejetée comme preuve** |
| **NexSIS 18-112** (plateforme nationale d'appels d'urgence), mise en service au CODIS-CTA 2A mi-décembre 2023 | https://www.corsenetinfos.corsica/Premiere-pour-le-SIS-de-Corse-du-Sud-NexSIS-pour-localiser-en-direct-les-appels-de-detresse_a77817.html (Corse Net Infos, publié le 03/05/2024) | Diapositive « Pourquoi maintenant » du pitch ; expérience naturelle envisagée | Vérifiée le 2026-12-10 : l'article dit « Depuis l'entrée en service de NEXSIS mi-décembre, 22 000 appels ont été réceptionnés » et présente le SIS 2A comme le premier en France. Mois confirmé, jour exact non publié |
| **Avis de la Collectivité de Corse sur le SDACR de Corse-du-Sud** (rapport n° 2021/228/CP, commission permanente du 28 mai 2021, `2021228CP.pdf`) | https://www.isula.corsica/assemblea/docs/RapportCP/2021228CP.pdf | Recherche du nombre de casernes et de la flotte | Vérifiée le 2026-12-10 : PDF de 4 pages, titre contrôlé. **Correction** : le texte est extractible (`pdftotext`, environ 980 mots), mais il ne donne ni nombre de casernes ni inventaire de flotte (seulement des objectifs, par exemple un VTU par CIS, un CIS à créer sur la Rive Sud d'Ajaccio). **Non exploitable pour l'Objectif 4** |
| **Global Fire Atlas** (Andela et al. 2019, *ESSD* 11:529-552), **Day of burning dataset** (Dryad), **Canadian Fire Spread Dataset** (Barber et al. 2024, *Scientific Data* 11:764) | https://essd.copernicus.org/articles/11/529/2019/ ; https://datadryad.org/dataset/doi:10.5061/dryad.2jm63xswg ; https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11239873/ (titres vérifiée le 2026-12-10 ; le jeu Dryad couvre des feux de 400 ha et plus, le jeu canadien des feux de plus de 1 000 ha) | Recherche d'une durée de feu | Recherche web seulement. **Écartés** : leurs seuils de taille minimale (21 à 400 ha) excluent presque tous les feux corses, dont la médiane est de 0,33 ha |
| **NASA FIRMS** | https://firms2.modaps.eosdis.nasa.gov/, https://www.earthdata.nasa.gov/learn/find-data/near-real-time/firms, https://earthdata.nasa.gov/firms-faq | Recherche d'un délai de détection ou d'une durée de feu (`docs/audit/satellite-sources-scoping.md`) | Pages listées. **Écarté** après trois vérifications : les feux corses sont trop petits pour être détectés de façon fiable, et le délai mesuré dépend surtout du passage du satellite |
| **Copernicus EFFIS**, prévision du danger | https://forest-fire.emergency.copernicus.eu/about-effis/technical-background/fire-danger-forecast, https://forest-fire.emergency.copernicus.eu/applications/data-and-services, https://forest-fire.emergency.copernicus.eu/downloads-instructions | Piste pour le pré-positionnement et pour une source à ajouter au pitch | Cadrage seulement (« unverified — needs confirmation » sur les couches) |
| **Copernicus Sentinel-2 et NDVI 300 m** | https://documentation.dataspace.copernicus.eu/Registration.html, https://documentation.dataspace.copernicus.eu/Data/SentinelMissions/Sentinel2.html, https://land.copernicus.eu/en/products/vegetation/normalized-difference-vegetation-index-300m-v1.0, https://documentation.dataspace.copernicus.eu/Data/CopernicusServices/CLMS.html | Piste d'indicateur de sécheresse de la végétation | Cadrage seulement, rien n'a été téléchargé |
| **Oklahoma State University Extension**, « Firebreaks for Prescribed Burning » | https://extension.okstate.edu/fact-sheets/firebreaks-for-prescribed-burning.html | Annexe de `docs/issues/tactics-equipment-issues.md` (règles T17 et T19) | Source américaine. Elle illustre le récit présenté au jury, **sans réadmettre T17 et T19** |
| **WFCA**, « Understanding Backburning and Wildfire Suppression » | https://wfca.com/?p=9662 | Même annexe (règles T20, T21 et T26, contre-feu) | Idem |
| **LiveScience**, « Explainer: Back Burning and Fuel Reduction » | https://www.livescience.com/47280-explainer-back-burning-and-fuel-reduction.html | Même annexe | Idem |
| **USDA Forest Service**, drones et renseignement | https://www.fs.usda.gov/about-agency/features/mechanized-birds-wildland-firefighting-drone-intelligence | Annexe sur les drones, piste non appliquée | Aucun chiffre écrit dans `detection.json` |
| **Centre commun de recherche (JRC) de la Commission européenne**, « Europe's fire season is expanding, new JRC report shows », 5 décembre 2025 (rapport *Forest Fires in Europe, Middle East and North Africa 2024*) | https://joint-research-centre.ec.europa.eu/jrc-news-and-updates/europes-fire-season-expanding-new-jrc-report-shows-2025-12-05_en | Diapositive « Pourquoi maintenant » du pitch (allongement des saisons) | Vérifiée le 2026-12-10 : la page dit que la saison traditionnelle (début juin à mi-septembre) « continues to expand, with serious wildfires happening both earlier and later ». **Ne dit rien d'une extension vers le nord** : retirer « vers le nord » du pitch ou trouver une autre source |
| **Esri / Overwatch Aero** (avec l'USFS et le BLM) | https://www.esri.com/about/newsroom/?p=582712 | Même annexe : en 2022, plus de 400 pompiers ont été retirés d'un poste de nuit pendant le vol d'un drone | Étude de cas proche d'un fournisseur. **Non appliquée** |

---

## E. Dépôt et outils du projet

- Dépôt GitHub : https://github.com/Nessrine465/SMDIS-incendie
- Suivi d'avancement : https://smdis-progress-tracker.vercel.app
- Cahier des charges du client : `Exercice 1 - De la commande aux données - Corse.pdf`, à la racine du dépôt.

## F. Manques à combler

1. **Nombre de casernes et flotte du SIS 2A** : aucune source officielle accessible ne les donne. Il faut demander au SIS 2A son rapport d'activité, son SDACR et son ODOFDF.
2. **Effectifs** : les sources donnent 125, 214, 199 ou environ 208 professionnels selon l'année et la méthode de décompte. Ces chiffres ne sont pas réconciliés.
3. **Heure d'extinction ou de maîtrise des feux** : aucune source ouverte ne la contient. La seule piste est l'accès à la base Prométhée.
4. **URL à consigner** : consignées et vérifiées le 2026-12-10 pour la CRC Corse, NexSIS, l'avis sur le SDACR, les dalles Copernicus DEM, S16, OpenDFCI et les jeux de propagation. Reste : le site Prométhée (injoignable) et la licence de S09, S16 et S19.
5. **Fiches obsolètes** : S11 (chemin du fichier) et S12 (CORINE ou BD Forêt).
6. **Reproductibilité** :
   - les données brutes des feux, de la météo, du COG, de l'OFGL et de CORINE restent hors du dépôt, sous `FIRE_FORCE_DATA` ;
   - `sim/firesim/calibrate.py` code leur chemin en absolu.
