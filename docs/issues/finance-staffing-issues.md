# Issue : effectif SDIS 2A non stabilisé — blocage du pré-positionnement

Sources lues : `resultats-ahmed-mokni/equipment-notes.txt`, `equipment-verification.txt`,
`equipment.json`, `sources/fiches/S15-ofgl-comptes-sdis.md`.

## 1. Les trois chiffres (1 581 / 125 / 208) — lecture, « interprété, non confirmé »

Ce ne sont **pas trois mesures de la même chose**. Deux métriques différentes sont mélangées :

| Chiffre | Métrique | Année | Source | Statut |
|---|---|---|---|---|
| **1 581** | SPP-SPM **+** SPV (SSSM compris), PATS **exclus** | 2024 | DGSCGC, édition 2025, copie miroir faceaurisque.com (site officiel en erreur 403) | Officiel, mais lu sur un hébergement tiers |
| **125** | SPP-SPM **seuls** | 2023 | DGSCGC, édition précédente (chiffres 2023), même hébergeur miroir | Officiel |
| **208** | SPP **seuls** (arrondi, « environ ») | 2025 | Article de presse info.fr (13/06/2026), non officiel, sans document source précisé | Non officiel |

- **1 581** est un total combiné (214 SPP-SPM + 1 367 SPV pour 2024) ; `equipment.json` le porte comme
  `sdis_2a.effectif_total` avec statut `"publie"`. Ce n'est pas comparable directement à 125 ou 208,
  qui ne portent que sur les SPP.
- **125 vs 214 (composante SPP de 1 581) vs 208** sont trois valeurs du même indicateur
  (SPP seuls) sur trois années/sources différentes — et là il y a une vraie contradiction non résolue :
  Ahmed note lui-même que le passage de 125 (2023) à 214 (2024, +71 %) « ressemble à un changement de
  mode de comptage plutôt qu'à une hausse réelle », sans trancher. Le 208 (2025, presse, source non
  citée) retombe entre les deux sans confirmer ni l'un ni l'autre.
- Donc : **pas une simple histoire d'unités différentes** réglée sans ambiguïté — c'est un mélange de
  (a) deux métriques différentes (total vs SPP seuls) et (b) une série SPP-seuls elle-même instable
  dans le temps, avec une source officielle contredite par deux autres points (un officiel antérieur,
  un de presse). Marqué « fragile » à juste titre dans les notes de vérification.

## 2. S15 (OFGL) permet-il de vérifier l'effectif via le budget ?

**Non.** La fiche S15 est explicite : le fichier OFGL contient des montants comptables par SDIS,
exercice et agrégat, et **« ne contient ni effectifs, ni véhicules, ni casernes »**. Ce n'est pas un
problème d'accès (le fichier est ouvert et lisible, 757 lignes pour la Corse-du-Sud) — c'est une
absence structurelle de la donnée.

Un ratio « dépenses de personnel ÷ effectif » serait de toute façon invalidant pour vérifier l'effectif :
- L'agrégat « Frais de personnel » de l'OFGL couvre probablement SPP + SPV + PATS + SSSM ensemble (la
  fiche ne détaille pas de ventilation par catégorie de personnel), donc le diviser par un effectif
  SPP-seuls ou par le total 1 581 mélangerait des périmètres différents.
- Il n'y a, dans S15, aucun effectif indépendant à comparer : on ne pourrait que vérifier la cohérence
  interne d'une hypothèse déjà posée, pas trancher entre 125/214/208.

Conclusion : **la donnée financière existe mais est muette sur l'effectif — elle est absente pour cet
usage, pas seulement inaccessible.**

## 3. Blocage du pré-positionnement — à dire sans détour

C'est un **bloquant dur**, et l'effectif contesté n'en est que la partie visible :

- `equipment.json → sdis_2a.casernes = null` : **aucun nombre de centres d'incendie et de secours (CIS)**
  n'est connu pour le SIS 2A dans une source accessible.
- `equipment.json → sdis_2a.flotte = []` : **aucun inventaire de véhicules** (liste vide, pas une
  estimation à zéro).
- Les seuls indices de flotte/casernes dans les notes (SPF Magazine n° 1103, vers 2017 : « 22 CIS dont
  4 mixtes », « 250 véhicules dont 40 CCF ») viennent d'un lien mort, lus seulement dans un extrait de
  moteur de recherche, donc non vérifiables et datés.

Le pré-positionnement de ressources consiste à décider où placer des unités/équipages existants pour
couvrir le risque. Cela suppose de savoir **combien d'unités et d'équipages existent et où ils sont
basés**. Ici :
- On ne connaît même pas le nombre de casernes (points de départ possibles) ;
- On ne connaît pas la composition de la flotte (combien de CCFM/CCFS/etc., donc combien de capacités
  mobilisables) ;
- Et même l'indicateur le plus proche d'une taille d'effectif (1 581 / 125 / 208) est instable sur
  trois sources.

**Il n'existe donc rien à optimiser avec les données actuelles pour le volet pré-positionnement : ni le
nombre d'unités, ni leur localisation, ni une mesure stable de l'effectif disponible pour les armer.**
La seule voie de sortie documentée dans les notes est une demande directe au SIS 2A (rapport d'activité,
SDACR, ordre départemental d'opérations feux de forêts — ODOFDF) : aucune de ces pièces n'a été trouvée
en ligne.

## Recommandation

- Ne pas présenter `effectif_total = 1 581` comme un chiffre simple dans le simulateur ; l'annoter avec
  son périmètre exact (SPP-SPM + SPV, PATS exclus, année 2024, source miroir) et le désaccord documenté
  avec 2023/2025.
- Traiter casernes/flotte du SIS 2A comme **données manquantes bloquantes**, pas comme un simple champ
  à estimer : le modèle de pré-positionnement ne peut pas tourner sans un nombre d'unités et de points
  de départ, même approximatif et sourcé.
- Escalader la demande de données au SIS 2A (rapport d'activité / SDACR / ODOFDF) comme action
  prioritaire plutôt que de chercher une cinquième source web, le filon en ligne semblant épuisé.
