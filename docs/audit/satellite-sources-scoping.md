# Sources satellitaires : repérage (aucune source acquise)

**Statut : manque total.** Aucune source satellitaire ne figure dans `sources/fiches/S01-S15` ni dans `data/world-raw/`.

Le mot « satellite » n'apparaît que dans deux cas :
- des métadonnées d'interprétation d'images (CORINE, BD Forêt) ;
- une ligne du glossaire pour un futur modèle optionnel (M5-M7).

Aucun flux n'est téléchargeable en continu (`sources/fiches/S12-occupation-du-sol.md:21`, `docs/analyse/glossaire.md:54`).

`data/world-raw/altitude` contient le Copernicus DEM GLO-30. C'est un relief fixe, pas un flux satellitaire.

Ce document repère des candidats. Il ne télécharge rien.

Deux usages possibles :
- **pré-positionnement** : signal de sécheresse lent, utile des jours ou des semaines à l'avance pour placer les moyens ;
- **dispatch** : signal rapide, presque en temps réel, utile au moment de l'alerte.

## 1. NASA FIRMS : détections de feux actifs (VIIRS, MODIS)

- **Contenu :** points de feux actifs presque en temps réel. VIIRS à 375 m, MODIS à environ 1 km. Couverture mondiale, Corse comprise.
- **Fréquence :** nouvelles détections environ 3 h après le passage du satellite. Fichiers CSV, KML ou shapefile pour les dernières 24 h, 48 h ou 7 jours, plus une archive.
- **Accès et coût :** gratuit, open data. Le téléchargement des fichiers depuis la carte ne semble pas demander de clé. Les services WMS, WFS, l'API et les alertes e-mail demandent une « MapKey » gratuite, obtenue en ligne. **Non vérifié :** il faut confirmer que le téléchargement CSV se fait sans aucune inscription.
- **Usage :** dispatch. Il dit où un feu brûle maintenant. Ce n'est pas un signal de pré-positionnement.
- Sources : [FIRMS](https://firms2.modaps.eosdis.nasa.gov/), [présentation FIRMS sur Earthdata](https://www.earthdata.nasa.gov/learn/find-data/near-real-time/firms), [FAQ FIRMS](https://earthdata.nasa.gov/firms-faq)

## 2. Copernicus EFFIS : prévision du danger d'incendie (France, Corse)

- **Contenu :** indices quotidiens de danger (FWI canadien et indices proches). Ils utilisent les prévisions météo de l'ECMWF (environ 8 km) et de Météo-France (environ 10 km), à 1 à 10 jours. Des couches historiques et saisonnières existent aussi.
- **Fréquence :** prévision mise à jour chaque jour.
- **Accès et coût :** données annoncées comme libres. Les couches de danger passent par un service WMS qui peut renvoyer du GeoTIFF sans compte. Seul le téléchargement en masse du jeu ECMWF/GEFF demande une inscription gratuite. **Non vérifié :** les noms exacts des couches WMS, et l'export GeoTIFF de chaque couche. L'exemple d'URL trouvé porte une date de 2021 ; c'est sans doute un modèle.
- **Usage :** pré-positionnement. C'est le signal lent de sécheresse et de danger dont ce volet a besoin. EFFIS le calcule déjà : l'équipe n'a rien à modéliser. La prévision à 1 jour peut aussi aider au dispatch, mais ce n'est pas un flux de feux actifs.
- Sources : [prévision du danger EFFIS](https://forest-fire.emergency.copernicus.eu/about-effis/technical-background/fire-danger-forecast), [données et services EFFIS](https://forest-fire.emergency.copernicus.eu/applications/data-and-services), [instructions de téléchargement EFFIS](https://forest-fire.emergency.copernicus.eu/downloads-instructions)

## 3. Copernicus Data Space Ecosystem : Sentinel-2 (pour NDVI et NDMI)

- **Contenu :** images brutes Sentinel-2 L2A. Bandes à 10 m, dont B04 et B08 pour calculer le NDVI, et des bandes SWIR pour le NDMI. Aucun produit NDVI prêt à l'emploi n'est confirmé : il faut le calculer à partir des bandes (par exemple avec un evalscript dans le Data Space Browser ou l'API).
- **Fréquence :** un passage tous les 5 jours environ à cette latitude. Les nuages réduisent encore le nombre d'images utiles sur la Corse.
- **Accès et coût :** gratuit et ouvert selon la Sentinel Data Legal Notice. Il faut créer un compte gratuit sur le Copernicus Data Space Ecosystem.
- **Usage :** pré-positionnement. Indicateur lent de sécheresse de la végétation. Plus lourd que l'option 4 : le NDVI et le NDMI sont à calculer.
- Sources : [inscription CDSE](https://documentation.dataspace.copernicus.eu/Registration.html), [documentation Sentinel-2 CDSE](https://documentation.dataspace.copernicus.eu/Data/SentinelMissions/Sentinel2.html)

## 4. Copernicus Global Land Service : NDVI 300 m tous les 10 jours (alternative au n° 3)

- **Contenu :** un NDVI déjà calculé, à 300 m, en synthèses de 10 jours. Couverture mondiale.
- **Fréquence :** tous les 10 jours.
- **Accès et coût :** annoncé libre, avec obligation de citer la source. Le téléchargement en masse passe par le Copernicus Data Space Ecosystem (même compte que le n° 3). Un tutoriel de 2020 laisse penser que l'ancien portail demandait aussi un compte. **Non vérifié :** l'existence d'un accès sans compte (par exemple un service de tuiles WMS ou WMTS public) pour un premier essai.
- **Usage :** pré-positionnement, même rôle que le n° 3, avec moins d'effort car le NDVI est déjà calculé. La résolution est plus grossière (300 m contre 10 m). C'est sans doute acceptable pour un signal saisonnier à l'échelle de la commune.
- Sources : [produit NDVI 300 m CLMS](https://land.copernicus.eu/en/products/vegetation/normalized-difference-vegetation-index-300m-v1.0), [documentation des données CLMS sur CDSE](https://documentation.dataspace.copernicus.eu/Data/CopernicusServices/CLMS.html)

## Recommandation

| Source | Rôle | Effort | Confiance |
|---|---|---|---|
| Prévision du danger EFFIS | pré-positionnement (principal) | faible : déjà calculé, WMS/GeoTIFF, sans compte pour explorer | moyenne à haute |
| NASA FIRMS | dispatch (principal) | faible : téléchargement CSV, presque en temps réel | moyenne à haute |
| NDVI 300 m CLMS | pré-positionnement (secours) | moyen : compte CDSE nécessaire | moyenne |
| Bandes brutes Sentinel-2 (CDSE) | pré-positionnement (repli, plus de contrôle) | élevé : compte et calcul du NDVI | moyenne |

Aucune de ces sources n'a été téléchargée, testée ni intégrée. Les modalités d'accès non marquées « non vérifié » viennent de recherches en ligne. Il faut les confirmer sur les pages officielles avant d'écrire un script de téléchargement.
