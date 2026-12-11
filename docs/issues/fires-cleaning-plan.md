# Plan de nettoyage et consolidation : départs de feu (S01 + S02)

> **Statut : implémenté** (2026-12-10) dans `sim/firesim/fires_clean.py` (`load_points()`,
> `load_contours()`, `CLEANING_REPORT`), testé par `sim/tests/test_fires_clean.py`. Comptes obtenus
> conformes au plan : 22 699 → 22 080 lignes (S01 + S02), 13 191 → 12 574 feux pour S02, contours
> 1 380 → 1 376 feux. Seul écart documenté : 71 groupes strictement identiques à la clé composite
> au lieu de 68 (3 paires de doublons à l’intérieur des 27 groupes de feux distincts). Détail et
> consommateurs : `docs/methodologie/03-pipeline-et-nettoyage.md` §4.2.

Basé uniquement sur `README.md`, `sources/fiches/S01-ddtm2a-departs-1973-1989.md`,
`sources/fiches/S02-ddtm2a-departs-1990-2024.md`, et la règle déjà écrite dans
`docs/modele-cible/04-donnees-concurrentes.md` (section 1). Aucun chiffre inventé :
tout nombre cité ici provient de ces documents.

## 1. Résoudre les identifiants non uniques

`ID_DDT2A` (numéro Prométhée + date) n'est **pas** la clé, malgré ce qu'annoncent
les métadonnées DDTM. Dans S02, 172 valeurs d'`ID_DDT2A` sont partagées par 816
lignes (644 lignes « en trop » sur 13 191). Dans S01, 1 identifiant dupliqué par
fichier.

**Clé unique retenue (déjà fixée dans 04-donnees-concurrentes.md) :**
`(ID_DDT2A, code commune, heure du feu)`.

Pourquoi elle marche : sur les 172 groupes dupliqués par `ID_DDT2A` seul, 27
groupes ont une commune ou une heure différente et sont en réalité des feux
distincts (exemple cité : le numéro 3900 du 30/06/2006 existe pour FOCE à 0,08 ha
et pour PORTO-VECCHIO à 0,30 ha). Les 68 + 77 = 145 groupes restants partagent la
même commune et la même heure : ce sont bien le même feu, décrit une ou deux fois.

- 68 groupes : lignes strictement identiques → garder une ligne.
- 77 groupes : même identifiant/commune/heure, attributs différents
  (`LIEU_DIT`, `PR_4`, `CODE_CAR`, `SOURCE`, `CAUSE`, `SURFACE`) → une seule ligne
  choisie par règle de survie.
- 27 groupes : commune ou heure différente → garder les deux lignes comme feux
  distincts.

**Règle de survie** (ordre à appliquer quand plusieurs lignes partagent la clé) :
1. `SOURCE` : `DDT2A` (terrain) > `ONF` > `OPENDFCI2A` > `PROMETHEE` (export
   partiellement ressaisi à la main).
2. Cause renseignée (≠ `0`) avant cause inconnue.
3. `SURFACE` > 0 avant surface nulle.
4. À égalité stricte : première ligne du fichier (choix arbitraire documenté,
   pas une estimation).

Résultat attendu, déjà mesuré : 22 699 lignes brutes (S01 + S02) → 22 080 après
déduplication (619 lignes retirées) ; S02 seul : 13 191 → 12 574.

Pour S01 (1973–1989) : même clé composite appliquée par précaution, même si un
seul doublon par fichier y est documenté ; aucune règle de survie distincte n'est
nécessaire à ce volume.

## 2. Normaliser l'unité de surface (m² ↔ ha)

Règle déjà établie dans S01 : **diviser `SURFACE` par 10 000 pour les lignes de
1973–1980** (unité = m² ; comparaison aux contours 1949–1980 : rapport médian
0,00012 ≈ 1/10 000, et m² confirmé impossible en hectares vu que la Corse-du-Sud
fait 401 410 ha).

**Cutover exact** : césure au fichier/période, pas à une date calculée.
- Lignes issues de `L_DFCI_DEPART_FEUX_1973-1980_P_02A.dbf` → `SURFACE_m2 / 10000`.
- Toutes les autres lignes (1981–1989 et 1990–2024, fichiers déjà en hectares,
  rapport médian 1,3 et 1,0 respectivement contre les contours) → aucune
  conversion.

Conséquence pour le schéma : une seule colonne `surface_ha` en sortie, plus une
colonne de provenance (`surface_unite_source` = `m2` ou `ha`) pour que la
conversion reste auditable et réversible.

## 3. Schéma consolidé cible

Un enregistrement = un départ de feu, après déduplication, conforme au grain
`FaitDepartFeu` déjà défini dans `docs/modele-cible/01-diagramme.md` :

| Colonne | Origine | Note |
|---|---|---|
| `id_depart_cle` | `(ID_DDT2A, commune_code, heure_feu)` | clé unique après dédup |
| `date_key`, `heure` | `DATE_FEU`, `HEURE_FEU` | aucune transformation signalée |
| `territory_key` | `COMMUNE` (S01) convertie en code, ou `INSEE_COM` (S02, déjà rempli à 100 %) | jointure par code uniquement, jamais par nom |
| `surface_ha` | `SURFACE`, convertie si période 1973–1980 (règle §2) | |
| `surface_unite_source` | dérivé du fichier d'origine | `m2` ou `ha`, traçabilité de la conversion |
| `type_feu_key` | `TYPE_FEU` harmonisé : FF+FORET → `FORET` ; AFERPU+VEGETATION+FV → `AUTRE_VEGETATION` (règle S02 ; FV non défini officiellement, traité comme VEGETATION par hypothèse déclarée) | |
| `cause_key` | `CAUSE`, `0`/vide → `inconnue` | jamais imputée |
| `source_key` | `SOURCE` (S02 seulement ; S01 n'a pas ce champ — marquer `source_key = NULL` pour les lignes S01) | sert de traçabilité et de départage dans la règle de survie |
| `nb_depart` | constante = 1 | mesure additive |
| `periode_origine` | S01 ou S02, + sous-période (1973–1980 / 1981–1989 / 1990–2024) | lignage, obligatoire par ligne |
| `lignes_sources_brutes` | liste des lignes brutes (fichier + numéro de ligne ou `ID_DDT2A` brut) ayant produit cet enregistrement | 1 ligne pour un feu simple, 2 pour un groupe de 68/77 fusionné |

S01 est empilé après S02 par alignement des unités et des codes commune (décision
déjà actée dans la fiche S02 : « Les fichiers de 1973 à 1989 (S01) sont ajoutés
par empilement après alignement des unités et des communes »).

`PERIODE` (SAISON/HORS-SAISON) de S02 n'est pas reprise : la fiche documente 1 244
écarts avec la définition officielle (arrêté de juin 2018, 15 juin–30 septembre)
avant 2018 et 61 après. Un indicateur de saison est recalculé à partir de
`DATE_FEU`, jamais depuis la colonne `PERIODE` du fichier source.

## 4. Ce qui N'EST PAS réparable et doit rester un avertissement en aval

- **Effectifs et véhicules** : aucune donnée dans S01 ni S02 (ni ailleurs selon le
  README). Ne jamais remplir par une estimation ; ces valeurs deviennent des
  paramètres de simulation, explicitement marqués comme tels, jamais présentés
  comme mesurés.
- **Cause du feu** : 97–98 % à `0` (S01), 61 % vide/`0` (S02). Rester `inconnue`,
  ne jamais imputer, ne jamais exclure des analyses de cause faute de fiabilité.
- **Localisation exacte** : S01 1973–1980 placé au centroïde de la commune
  (carreau DFCI 2 km) ; S02 placé au centroïde d'un carreau DFCI 1 km × 1 km
  (précision ≈ 1 km). Ce n'est pas une position réelle du feu — à documenter
  partout où une carte ou une distance est calculée.
- **Déclin apparent du nombre de feux** (777 en 1990 → 122 en 2024) : la fiche
  S02 affirme explicitement que ceci n'est pas prouvé et peut venir d'un
  changement de méthode de saisie (Prométhée dominant dans les années 1990–2010,
  DDT2A/OpenDFCI après). Ne jamais présenter cette série comme une tendance réelle
  de l'activité des feux sans décomposition par `SOURCE` et par année au
  préalable — et même alors, le résultat reste une hypothèse, pas une preuve.
- **Absence de 2025** dans les deux sources, malgré un titre de jeu de données
  qui annonce 2025 : à signaler, jamais comblé par extrapolation.
- **27 groupes « feux distincts »** gardés sous le même `ID_DDT2A` : risque
  résiduel si deux feux distincts partagent aussi la même commune et la même
  heure (cas non observé mais non exclu par construction) — à signaler comme
  limite de la clé composite, pas comme un cas résolu.
