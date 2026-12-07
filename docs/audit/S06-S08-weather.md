# Audit S06 / S08 — données météo (lecture seule)

Date : 20261208. Portée : vérifier que les fichiers bruts décrits par les fiches existent
localement, et si les variables nécessaires à un indice proxy type IFM/FWI (température,
humidité, vent, pluie/sécheresse) sont réellement disponibles aujourd'hui dans le dépôt.

## Constat global

`data/raw` n'existe pas dans ce dépôt (`find`/`ls` : absent). Aucun répertoire `data/raw`
n'a jamais été commité (`git log --all --diff-filter=A --name-only` ne renvoie aucun
chemin `data/raw`). Les seuls fichiers météo présents sous `data/` sont :

```
data/staging/weather/station_crosswalk.csv   (253 lignes = en-tête + 252 postes)
```

Aucun `mdf_*.csv.gz`, aucun `Q_20_*.csv.gz`, aucun `.gz` lié à la météo nulle part dans
l'arbre (recherche `find . -iname '*.gz'` : seuls des fichiers de test de dépendances
Python dans `sim/.venv`, sans rapport). `pipeline/weather/` ne contient qu'un seul script,
`build_station_crosswalk.py`, qui lit `data/raw/index_weather/s08_q20_*/*.csv.gz` et
`data/raw/territory/.../communes_2A.geojson` — ces chemins d'entrée n'existent pas non
plus localement. Le script n'est donc pas ré-exécutable en l'état ; le fichier de sortie
`station_crosswalk.csv` a été produit à un moment où `data/raw` existait (sur la machine
d'un membre de l'équipe), puis seul le résultat a été conservé/commité.

## S06 — Météo des forêts (niveau de danger officiel)

- **Fichiers bruts annoncés dans la fiche** : `mdf_2024.csv.gz`, `mdf_2025.csv.gz`,
  `mdf_2026.csv.gz`, + PDF de présentation. **Aucun n'est présent localement.**
- **Granularité confirmée par la fiche** (pas re-vérifiable ici puisque le fichier est
  absent) : une ligne = un département × un jour, `niveau_j1`/`niveau_j2` (prévision à
  J+1/J+2, pas une mesure du jour même).
- **Couverture temporelle** : saison uniquement, 2024-06-03→09-30, 2025-06-03→09-30,
  2026-05-28→10-05. Donc **une seule saison (2024) chevauche les données de feux**
  (119 jours selon le README), avec seulement 3 jours au niveau 3 — l'échantillon annoncé
  par l'équipe pour calibrer un seuil est bien trop fin, confirmé.
- **Verdict : GAP.** La source existe en théorie (data.gouv.fr, accès direct sans clé
  d'après la fiche) mais aucun fichier brut n'est présent dans ce dépôt pour vérification
  ou ré-utilisation immédiate. À retélécharger si besoin de re-vérifier les chiffres de
  la fiche.

## S08 — Climatologie quotidienne (Q_20_*, 1950–2026)

- **Fichiers bruts annoncés dans la fiche** : quatre fichiers `Q_20_*` (RR-T-Vent et
  « autres paramètres », chacun en version ancienne 1950–2024 et récente 2025–2026).
  **Aucun n'est présent localement.**
- **Ce qui survit** : `data/staging/weather/station_crosswalk.csv`, un dérivé qui liste
  252 postes du département 20 (Corse) avec rattachement à une commune de 2A par
  point-dans-polygone. Comptage vérifié directement sur ce fichier :
  **104 postes `2A`, 148 `2B_ou_hors_2A`** — soit exactement 104/252, ce qui confirme le
  chiffre cité dans le README et dans la fiche S08. Ce chiffre est donc fiable, mais ce
  n'est qu'un rattachement géographique (poste → commune), pas une donnée météo
  quotidienne : la table ne contient ni dates ni mesures (colonnes :
  `num_poste, nom_usuel, lat, lon, alti, commune_code, departement, methode`).
- **Verdict : GAP.** Comme pour S06, les CSV bruts (les seuls à contenir `TX`, `RR`,
  `FFM`, `UN`, `UM` par jour) sont absents. Les pourcentages de complétude cités dans la
  fiche (ex. « chaque jour de juin à septembre, 1990–2024, au moins un poste renseigne
  chacun des cinq champs ») ne sont pas re-vérifiables sur ce dépôt en l'état — ils
  reposent sur un fichier qui n'existe plus ici. Rien dans cet audit ne contredit ces
  chiffres, mais rien ne les reconfirme non plus : à traiter comme une affirmation de la
  fiche, pas comme un fait vérifié dans ce passage.

## Variables nécessaires à un indice proxy type IFM/FWI — présentes ou manquantes ?

| Variable (rôle FWI/IFM) | Champ visé | Présente localement, utilisable maintenant ? |
|---|---|---|
| Température max | `TX` | **Non** — uniquement dans le CSV brut S08, absent du dépôt |
| Humidité relative | `UN`, `UM` | **Non** — idem |
| Vent moyen | `FFM` | **Non** — idem |
| Pluie / indice de sécheresse | `RR` | **Non** — idem |
| Rattachement poste → commune 2A | `station_crosswalk.csv` | **Oui**, seul artefact météo présent, mais ne contient aucune mesure quotidienne |
| Niveau de danger officiel (cible/validation) | `niveau_j1`/`niveau_j2` (S06) | **Non** — absent du dépôt |

**Conclusion pour l'Objectif B (seuil de niveau de danger)** : à l'instant de cet audit,
**aucune des variables météo quotidiennes nécessaires à la construction d'un indice
proxy (température, humidité, vent, pluie) n'existe en forme utilisable dans ce dépôt.**
Seul le squelette de jointure géographique (quel poste appartient à quelle commune de
Corse-du-Sud) a été conservé. Les chiffres de complétude et de couverture cités dans les
fiches S06/S08 (104/252 stations, disponibilité quotidienne 100 % en saison 1990-2024,
une seule saison commune avec les feux) sont internes cohérents et le compte 104/252 a
été re-vérifié directement sur le fichier existant — mais la faisabilité du proxy
dépend de fichiers bruts qui doivent être retéléchargés avant toute étape de
construction ou de calibration. Rien dans cet audit n'indique une fabrication de
chiffres : les deux fiches sont correctement remplies et cohérentes entre elles et avec
le README ; le problème est une absence de données locales, pas une fiche erronée.
