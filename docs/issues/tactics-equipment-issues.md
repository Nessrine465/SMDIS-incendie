# Tactiques et détection : écarts entre la recherche et le modèle

Périmètre : comparer la recherche d'Ahmed Mokni sur les tactiques et la détection (`resultats-ahmed-mokni/`) avec ce que `web/src/tactics.js` charge réellement dans le modèle de réponse. La référence est `docs/tactics-integration.md`. La vérification porte sur le fichier généré `web/public/data/tactics.json`, pas seulement sur le texte de la doc.

## Constat : les 4 règles douteuses sont exclues

`web/src/tactics.js` contient une table `EXCLUSION_REASONS` (lignes 28-31). Une fonction `exclusionReason()` filtre chaque règle avant son ajout au tableau `rules[]` (lignes 79-91). Contenu de `web/public/data/tactics.json` :

- `rules` : 22 règles ;
- `excluded` : `["T07", "T08", "T17", "T19", "T23", "T25"]` ;
- T02 et T24 (statut « interprété », non contradictoires) font partie des 22 règles chargées.

Le code correspond donc à la doc. Statut par règle :

| Règle | Dans le modèle actif ? | Risque si elle était incluse |
|---|---|---|
| **T06** | Incluse (publiée, non contestée) | Aucun. C'est la règle correcte : pas d'attaque de front par vent fort. Le risque venait seulement de T07 appliquée en même temps. |
| **T07** | **Exclue** (raison codée qui cite T06) | Le modèle pourrait conseiller de « casser la tête du feu par l'intérieur » par vent fort ou accès difficile. Cela contredit T06 : personne devant la tête du feu. |
| **T17** | **Exclue** | Le modèle pourrait conseiller un forestage devant le feu sans ordre du COS. Cela place du personnel devant la tête du feu et contredit T02 et T06. Un vrai forestage demande des engins lourds et l'accord du COS. |
| **T23** | **Exclue** | Les conditions de la règle oublient le critère de végétation (densité, hauteur, sécheresse) présent dans la source. Elle s'appliquerait à tout feu moyen ou grand avec un vent modéré ou plus. Elle prendrait le pas sur T04, T07 et T15, mieux conditionnées, et pousserait vers une posture défensive par défaut. |
| **T25** | **Exclue** | Sa consigne de dernier recours (« s'abriter derrière l'engin ou un relief ») contredit la pratique admise pour un équipage de CCF encerclé : rester en cabine, autoprotection activée, portes fermées. Le modèle pourrait donner une consigne qui augmente le risque. |
| **T08** | **Exclue** (sans source, `statut: non vérifié`) | Risque faible. C'est du bon sens : ne pas s'engager seul, tenir sa position. La relecture croisée l'a jugée « conforme » malgré l'absence de source. L'exclusion est prudente, pas urgente. |
| **T19** | **Exclue** (sans source, `statut: non vérifié`) | Risque faible aussi : débroussailler près d'un bâtiment menacé tant que le feu est loin. L'exclusion est une précaution, le contenu n'est pas dangereux. |

Bilan : le jeu de règles actif ne contient aucune des 4 règles contradictoires. Les deux règles sans source (T08, T19) sont aussi exclues. C'est plus strict que nécessaire sur le fond, mais conforme au niveau de sourçage du projet.

## Risques restants malgré les exclusions

- La raison d'exclusion est un texte codé en dur, indexé par identifiant de règle. Ce n'est pas un contrôle structurel. Si `tactics.json` est régénéré et que les identifiants changent, ou si T07, T17, T23 ou T25 sont corrigées, la liste de `tactics.js` ne le saura pas. Le filtre est une liste manuelle, pas un détecteur de contradiction.
- T10, T11 et T12 (défense d'interface, confinement, évacuation) peuvent s'appliquer en même temps. `docs/tactics-integration.md` le note : « pas d'ordre de priorité ». Cette ambiguïté touche les 22 règles incluses et n'est suivie nulle part ailleurs.
- L'appariement n'évalue que le vent, la taille et l'accès. `enjeux`, `renforts_delai_min` et `accès difficile` ne sont pas calculés. Les règles qui en dépendent (plusieurs des 22) ne s'affichent jamais. Le chiffre « 22 règles actives » est donc surestimé.

## Données de détection : inutilisables pour l'instant, et non branchées

`web/src/` et `docs/` ne contiennent aucun module de détection équivalent à `tactics.js`. La détection n'est pas chargée dans le modèle. Le manque de sources n'a donc pas d'effet aujourd'hui, mais il empêche de l'ajouter proprement :

- Sur 6 méthodes de détection dans `detection.json`, 2 seulement ont des chiffres sourcés :
  - `vigie` : portée 20,6 km, **aucun délai de détection** (`delai_detection_min: null`) ;
  - `camera` : portée 11 km, délai 3 min. C'est la borne haute d'une fourchette de 15 s à 3 min, tirée d'un seul essai de 6 semaines relayé par la presse, pas d'une étude publiée.
- `drone`, `patrouille`, `public` (18/112) et `satellite` : portée et délai à `null`. Aucun chiffre utilisable.
- Les 2 méthodes sourcées restent fragiles. Le chiffre de `vigie` vient d'une étude portugaise, pas corse. Celui de `camera` vient d'un seul essai court ; le chiffre alternatif de 20 km est annoncé par le fournisseur.

**Constat : le délai de détection n'est pas utilisable comme entrée du modèle.** 4 méthodes sur 6 n'ont aucune source. Les 2 autres reposent sur des données non locales ou peu rigoureuses. Un paramètre « délai de détection » tiré de ce fichier serait surtout supposé, pas mesuré pour le SDIS 2A. Il ne faut pas l'ajouter au modèle de dispatch tant que d'autres méthodes ne sont pas sourcées. Seule alternative : limiter le modèle à la couverture caméra (la seule méthode avec portée et délai), avec l'avertissement visible.

## Recommandations

1. Aucune correction de code urgente pour les tactiques : le filtre exclut déjà T07, T08, T17, T19, T23 et T25.
2. Remplacer la table `EXCLUSION_REASONS` par un contrôle qui relit la liste « douteuse » de `tactics-verification.txt` à chaque mise à jour des données. Une régénération ne pourra plus réadmettre une règle signalée.
3. Fixer un ordre de priorité documenté pour T10, T11 et T12 avant de s'appuyer sur les 22 règles dans une démo.
4. Ne pas ajouter le délai de détection au modèle. Si une démo en a besoin, le limiter à la caméra et l'indiquer comme estimation tirée d'un seul essai.

## Annexe : recherche internationale sur les coupures, le contre-feu et la détection par drone

Contexte : l'objectif hybride (dispatch par apprentissage par renforcement, routage routier, escouade de drones) s'appuie sur deux familles de techniques déjà présentes dans la doctrine de 28 règles, et sur le manque de détection décrit plus haut. Cette annexe ajoute des sources **étrangères, hors SDIS 2A**. Elle ne change **pas** les règles actives de `web/src/tactics.js`. Elle n'ajoute **aucun** chiffre à `detection.json`. Elle documente ce qui existe ailleurs, comme piste pour un sourçage futur.

### Coupures et contre-feu (en lien avec T17, T19, T20, T21, T22, T26)

- **Firebreak (coupure de combustible)** : bande de végétation dégagée devant le feu, assez large pour que le front ne la franchisse pas. Même famille que **T17** (forestage) et **T19** (débroussaillement d'urgence), toutes deux **exclues** du modèle actif (T17 : pas de contrôle d'accord du COS dans les données ; T19 : sans source, `statut: non vérifié`). Source : Oklahoma State University Extension, « Firebreaks for Prescribed Burning » — https://extension.okstate.edu/fact-sheets/firebreaks-for-prescribed-burning.html
- **Backburning (contre-feu)** : feu allumé volontairement le long d'une coupure, en direction du front, pour brûler le combustible avant son arrivée. Même famille que **T20, T21 et T26** (contre-feu, brûlage tactique), déjà actives et réservées à l'accord du COS. Les sources préviennent que la technique demande une grande expérience. Elle dépend de la météo, du relief et de la végétation au moment de la décision. Cela rejoint le contrôle COS de la doctrine.
  - WFCA, « Understanding Backburning and Wildfire Suppression » — https://wfca.com/?p=9662
  - LiveScience, « Explainer: Back Burning and Fuel Reduction » — https://www.livescience.com/47280-explainer-back-burning-and-fuel-reduction.html

**Constat** : ces sources confirment que les techniques de T17 et T19 sont des pratiques courantes à l'étranger. Mais elles sont américaines, ni françaises ni propres au SDIS 2A. Elles n'atteignent pas le niveau de sourçage du projet et ne justifient pas de réadmettre T17 ou T19. Elles servent seulement de contexte pour la présentation.

### Détection par drone : piste proposée, non appliquée

Dans `detection.json`, la méthode `drone` a `portee_km` et `delai_detection_min` à `null`. Deux études de cas donnent des repères internationaux. Ils sont **proposés pour plus tard, écrits dans aucun fichier de données et absents du modèle** :

- USDA Forest Service : drones à voilure fixe qui suivent le périmètre d'un feu et donnent une vue de la situation en temps réel. Aucune portée ni délai chiffré. https://www.fs.usda.gov/about-agency/features/mechanized-birds-wildland-firefighting-drone-intelligence
- Esri / Overwatch Aero (avec l'USFS et le BLM) : vue de la situation en direct et cartographie du périmètre. Sur un feu de 2022, le commandant a retiré plus de 400 pompiers d'un poste de nuit pendant le vol du drone. C'est un repère sur le repos des équipes, pas sur la portée de détection. https://www.esri.com/about/newsroom/?p=582712

**Pourquoi la piste reste non appliquée** : les deux sources sont un article d'une agence fédérale américaine et une étude de cas proche d'un fournisseur. Elles sont moins rigoureuses que l'essai caméra de 6 semaines, et non locales (pas de conditions corses ni de maquis méditerranéen). Selon la recommandation 4, le délai de détection ne doit pas entrer dans le modèle. S'il y entre un jour, le limiter à `camera`. Ces deux sources drone sont au mieux une piste pour trouver un vrai chiffre sourcé, pas un substitut.
