# Audit : S15 (OFGL comptes SDIS) et données géographiques réelles

Audit lecture seule. 2026-12-08.

## Tâche A — S15 : OFGL, comptes des SDIS

### Fichier revendiqué
La fiche `sources/fiches/S15-ofgl-comptes-sdis.md` déclare le fichier ouvert
`data/raw/context/ofgl-sdis/ofgl-base-sdis.csv`. Ce chemin **n'existe pas**
dans ce dépôt (`SMDIS-incendie`) : aucun dossier `data/raw/context/`, aucun
fichier `ofgl*.csv` trouvé par une recherche insensible à la casse sur
`ofgl`, `comptes`, `budget`. Seule la fiche elle-même existe.

**Verdict : GAP.** Le fichier de données brutes n'est pas accessible dans ce
dépôt — probablement resté dans l'arborescence de travail d'Ahmed Mokni ou
dans un autre dossier du projet (`project-fire-force` ou équivalent), non
copié ici. Seule la fiche de synthèse (texte, pas de données) a été retrouvée.

### Conflit d'effectifs SDIS 2A (1 581 / 125 / 208)

Contexte retrouvé dans `../resultats-ahmed-mokni/` (dossier frère, **hors**
de ce dépôt) : `equipment-notes.txt` et `equipment-verification.txt`.

- **1 581** = 214 SPP-SPM + 1 367 SPV, DGSCGC « Statistiques des SIS »,
  édition 2025, chiffres **2024** (copie tierce sur faceaurisque.com, le
  site officiel renvoyant 403).
- **125** = SPP-SPM seuls, même publication DGSCGC, édition antérieure,
  chiffres **2023** (125 SPP-SPM + 1 344 SPV + 46 non-SP).
- **208** = chiffre de presse non officiel (info.fr, 13/06/2026), sans
  document source précisé, ~1 015 SPV et 97 PATS.

Ahmed a lui-même documenté l'écart 125→214 SPP (+71 % en un an, probable
changement de mode de comptage, non confirmé) et l'écart avec la presse
(1 367 vs ~1 015 SPV), et a recoupé avec un document officiel distinct
(rapport Assemblée de Corse 2025/E3/168, chiffres combinés 2A+2B) qui est
compatible en ordre de grandeur.

**S15 ne résout pas ce conflit : il ne peut pas le résoudre.** La fiche S15
le dit explicitement : le jeu de données OFGL contient des **comptes
financiers par agrégat (frais de personnel en euros, équipement, etc.)**,
pas d'effectifs en nombre de personnes (« Ne contient ni effectifs, ni
véhicules, ni casernes », « Manque documenté : aucun effectif ni véhicule
en nombre »). C'est un jeu de données disjoint du problème.

Recherche dans tout `SMDIS-incendie` pour toute autre résolution : les seules
occurrences de « 1 581 » sont dans `web/public/data/equipment.json` et
`docs/tactics-integration.md`, qui **reprennent** le chiffre avec la mention
« fragile » / « effectif total fragile (chiffres variables selon les
années) » — aucune résolution, juste une propagation honnête de
l'incertitude, conforme à la norme du projet de ne jamais inventer un
chiffre.

**Conclusion : le conflit de staffing reste non résolu**, et correctement
signalé comme tel partout où il est repris. Il faudrait contacter le SIS 2A
directement (rapport d'activité, SDACR, ODOFDF) pour trancher — ce que les
notes d'Ahmed recommandent déjà.

## Tâche B — Données géographiques réelles (`data/world-raw/`)

`PROVENANCE.md` documente une origine, une licence et une date pour chacun
des 4 jeux de données :

| Jeu de données | Origine documentée | Statut |
|---|---|---|
| `communes_2A.geojson` | IGN ADMIN EXPRESS, copié depuis `project-fire-force/.../s11-ign-adminexpress-wfs-2a/` | Présent (10,6 Mo), origine claire mais dérivée (copie, pas téléchargement direct documenté ici) |
| `osm/corse-latest.osm.pbf` | Geofabrik/OSM, extrait du 2026-12-07 | Présent (33 Mo), origine et date claires |
| `bdforet/BDFORET_2-0__SHP_LAMB93_D02A_2017-05-10/` | IGN BD FORÊT v2.0, dépt. 2A, millésime 2017-05-10 | Présent (150 Mo, un seul jeu départemental), origine et date claires. Millésime 2017 (donc **daté de ~9 ans**, non signalé comme limite dans PROVENANCE.md) |
| `altitude/Copernicus_DSM_COG_10_*.tif` (4 dalles) | Copernicus DEM GLO-30, 30 m | 4 fichiers présents, origine claire |

### Couverture des 4 dalles DEM
Dalles présentes : `N41_E008`, `N41_E009`, `N42_E008`, `N42_E009`.
Chaque dalle Copernicus GLO-30 couvre 1°×1° (bord sud-ouest nommé).
Ensemble, ces 4 dalles couvrent **41–43°N, 8–10°E**.
La Corse entière tient dans 41,3–43,0°N / 8,5–9,6°E ; la Corse-du-Sud (2A)
est la moitié sud, à l'intérieur de 41–42,5°N environ.
**La couverture est donc complète** pour la Corse-du-Sud (et suffisante
pour toute la Corse) : aucune dalle manquante, aucun trou aux bords du
département.

### Limites non bloquantes relevées
- BD Forêt millésime 2017 : la végétation réelle a pu changer (coupes,
  incendies passés, reboisement) ; PROVENANCE.md ne signale pas cet écart
  de fraîcheur alors qu'il le fait pour d'autres limites.
- La correspondance végétation → combustible et les paramètres de
  propagation par combustible sont explicitement marqués « hypothèses, non
  vérifiées » par PROVENANCE.md lui-même — cohérent avec la norme du projet.
- Les contours de feux DDTM 2A (calibration) sont identifiés comme
  disponibles mais pas encore utilisés.

**Verdict global tâche B : ACCESSIBLE.** Les 4 familles de données réelles
sont présentes sur disque, documentées avec origine/licence/date dans
`PROVENANCE.md`, et la couverture géographique des dalles DEM est complète
pour Corse-du-Sud. Seule réserve : le millésime 2017 de BD Forêt n'est pas
signalé comme limite de fraîcheur dans PROVENANCE.md.
