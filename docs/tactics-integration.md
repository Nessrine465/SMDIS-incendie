# Intégration de la doctrine et des moyens

Données issues d'une recherche documentaire externe, hors dépôt (lecture croisée faite). Générées par
`node web/scripts/validate-research.mjs` (valide puis écrit `web/public/data/tactics.json` et `equipment.json`).

## Chargé
- **22 règles** sur 28 (20 « publié », 2 « interprété » : T02, T24). Affichées dans le panneau d'une unité « sur place »
  avec identifiant, source et badge de statut. Une règle « interprétée » est toujours signalée comme non officielle.
- **Moyens** : types de simulation CCF/VLHR/VSAV gardent les vitesses de travail d'origine, marquées `assumed`
  (aucune vitesse sourcée dans la recherche). Les 6 véhicules de la recherche et l'effectif SDIS 2A (1 581, fragile)
  sont conservés pour affichage.
- Si un fichier est absent ou invalide, le jeu codé en dur est utilisé (moyens) ou aucune règle n'est affichée (doctrine).

## Exclu (liste `excluded` du fichier, avec motif)
- T08, T19 : aucune source (statut non vérifié).
- T07 : contredit T06. T17 : forestage sans ordre du COS, personnel en avant du feu. T23 : critère végétation absent.
  T25 : consigne ambiguë, potentiellement dangereuse.
- Aucune règle n'est marquée « dangereuse » dans la recherche.

## Appariement
Une règle n'est applicable que si chaque condition contraignante (liste ne couvrant pas toutes les valeurs) est évaluée
ET satisfaite. Calculés : vent (paramètre du scénario), taille du feu (prévision du modèle, non calibrée), accès
(classe du dernier tronçon de l'itinéraire : route/piste). **Non calculés** : enjeux, délai des renforts, accès « difficile » :
les règles qui en dépendent ne sont pas affichées (leur nombre est indiqué).
Le combustible et la pente au départ de feu sont affichés en contexte, mais aucune règle ne les utilise.

## Encore non vérifié
- Seuils vent (15/30 km/h) et taille (1/10/100 ha) : **hypothèses non sourcées**.
- Règles « publié » : documents secondaires (SDIS 42, ODO Ain, ECASC, DGSCGC) ; guide national illisible ;
  aucun ordre d'opérations du SDIS 2A. Validation par un officier FDF du SDIS 2A requise.
- T18 : article de la loi 2023-580 non vérifié. T10/T11/T12 : pas d'ordre de priorité.
- Situations absentes : pente/relief, engin piégé, saute de vent, largages, lignes HT, victimes, manque d'eau, nuit, perte radio.
- Les unités du monde (CCF, VLHR, VSAV) ne correspondent pas aux types de la recherche (CCFL/CCFM/CCFS/CCGC).
