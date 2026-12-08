# Audit S01 / S02 — départs de feu (DDTM 2A)

Audit en lecture seule. Portée : S01 (1973–1989) et S02 (1990–2024).

## S01 — DDTM 2A, départs de feu 1973–1989

**Verdict : GAP — données brutes absentes du dépôt.**

- Fichiers annoncés par la fiche (`sources/fiches/S01-ddtm2a-departs-1973-1989.md`, ligne 3) :
  `L_DFCI_DEPART_FEUX_1973-1980_P_02A.dbf` et `L_DFCI_DEPART_FEUX_1981-1989_P_02A.dbf`, avec une
  provenance annoncée à `data/raw/fire/ddtm2a-feux-1973-2025/PROVENANCE.txt`.
- Recherche sur le dépôt (`find . -iname '*depart*' -o -iname '*incendie*' -o -iname '*feu*'`) : **aucun
  fichier `.dbf`, aucun dossier `data/raw/`, aucun `PROVENANCE.txt` pour le feu.** Seul `data/world-raw/PROVENANCE.md`
  existe, et il ne concerne pas les feux (BD Forêt, altitude, OSM, communes).
- Script de lecture annoncé dans la section « Obstacles » de la fiche : `pipeline/fire/dbf_reader.py`.
  Le dépôt n'a que deux sous-dossiers dans `pipeline/` : `pipeline/territory/` et `pipeline/weather/`.
  **Il n'existe pas de `pipeline/fire/` ni de `dbf_reader.py`.**
- Aucune sortie staging/consolidée pour les feux : `data/staging/` ne contient que `data/staging/weather/`.
  Aucune table `FaitDepartFeu` ou équivalent n'a été trouvée dans le dépôt (recherche `grep -rl FaitDepartFeu`
  sans résultat en dehors de la doc de modèle).
- Cohérent avec `README.md` (dépôt racine), section « Données brutes » : *« Les données brutes (325 Mo)
  ne sont pas dans le dépôt. »* — l'absence est donc annoncée comme volontaire (325 Mo, hors dépôt),
  pas une perte accidentelle ; mais cela signifie que les chiffres de la fiche S01 (9 508 lignes,
  3 190 + 6 318, 97–98 % de causes à 0, etc.) ne sont **pas vérifiables depuis ce dossier**, faute du
  fichier source ou d'un script exécutable.

## S02 — DDTM 2A, départs de feu 1990–2024

**Verdict : GAP — données brutes absentes du dépôt.**

- Fichier annoncé (`sources/fiches/S02-ddtm2a-departs-1990-2024.md`, ligne 3) :
  `L_DFCI_DEPART_FEUX_1990-2024_P_02A.dbf`. Même recherche que ci-dessus : **fichier absent**, pas de
  dossier `data/raw/fire/`.
- Même constat que S01 pour le script de lecture (`pipeline/fire/` absent) et pour la sortie
  staging/consolidée (absente).
- Aucun dossier `resultats-ahmed-mokni/` trouvé dans le dépôt (recherche `find . -iname 'resultats*'`
  sans résultat) : les fichiers `*-verification.txt` mentionnés dans la consigne ne sont pas présents
  ici, donc impossibles à croiser.

## Croisement avec les chiffres du README principal

Le `README.md` racine (section « Constats principaux ») annonce : *« 172 identifiants sur 816 lignes :
22 699 lignes brutes, 22 080 après déduplication »*. Ces mêmes chiffres, avec plus de détail, sont dans
`docs/modele-cible/04-donnees-concurrentes.md` (section 1 et 4) :

- 172 identifiants partagés par 816 lignes dans S02 (68 groupes identiques + 77 groupes « même feu,
  attributs différents » + 27 groupes « feux distincts »), S01 n'ayant qu'un doublon par fichier.
- Total brut S01+S02 = 9 508 (S01, d'après sa propre fiche : 3 190 + 6 318) + 13 191 (S02) = **22 699**,
  ce qui correspond exactement au chiffre du README et de `04-donnees-concurrentes.md`.
- Après déduplication : 22 080 (619 lignes retirées), détaillé comme S02 seul passant de 13 191 à 12 574.
- L'unité de surface (m² avant 1980, hectares à partir de 1981) est documentée de façon cohérente entre
  la fiche S01 (ligne « Profil qualité », règle « diviser la surface de 1973–1980 par 10 000 ») et
  `docs/modele-cible/04-donnees-concurrentes.md`.

**Ces nombres sont donc *internes et cohérents* entre les fiches S01/S02 et le README/les docs de modèle
cible : ils se recoupent sans contradiction.** Mais comme le fichier `.dbf` source et tout script de
recalcul sont absents de ce dépôt, aucun de ces chiffres (9 508 ; 13 191 ; 172/816 ; 22 699 → 22 080 ;
le ratio d'unité m²/ha) n'est **recalculable ni vérifiable depuis cet environnement** — leur exactitude
dépend entièrement de la fiabilité du travail déclaré par Menad Ouassim au moment où le fichier a été
ouvert (20261120), hors de ce dépôt.

## Bottom line

| Source | Fichier brut | Script | Staging/consolidé | Accès ici |
|---|---|---|---|---|
| S01 | absent | absent (`pipeline/fire/dbf_reader.py` introuvable) | absent | **GAP** |
| S02 | absent | absent | absent | **GAP** |

Les deux sources sont documentées de façon détaillée et cohérente (fiches + modèle cible), mais
**aucune donnée brute de feu n'est présente ou reconstructible dans ce dossier de projet** — c'est un
gap matériel (325 Mo volontairement hors dépôt selon le README), pas un problème de qualité de la
documentation elle-même.
