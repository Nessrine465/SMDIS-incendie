# 🔥 SMDIS — Feux de forêt en Corse

**Plateforme Data & IA d’aide à la décision pour le SDIS 2A**

🔗 [Accéder au dashboard interactif Streamlit](LIEN_STREAMLIT)

## Présentation

SMDIS est un projet Data & Intelligence Artificielle visant à anticiper les risques d’incendie en Corse, à optimiser les ressources du SDIS 2A et à améliorer la prise de décision opérationnelle pour la saison 2027.

## Problématique

Comment exploiter les données historiques, météorologiques et territoriales pour anticiper les incendies et optimiser les stratégies d’intervention ?

## Objectifs

- Identifier les zones à risque.
- Anticiper les départs de feu.
- Optimiser l’allocation des ressources.
- Déterminer les seuils de déclenchement du dispositif renforcé.
- Améliorer la coordination des interventions.

## Pipeline de données

- **Ingestion :** collecte des données historiques, météorologiques et territoriales.
- **Raw :** stockage des données brutes.
- **Staging :** nettoyage, normalisation et contrôles qualité.
- **Consolidated :** intégration dans le modèle de données cible.

## Architecture de la solution

    Sources de données
            ↓
    Pipeline Data Engineering
            ↓
    Modèle de données consolidé
            ↓
    Machine Learning & Simulation
            ↓
    Dashboard Streamlit
            ↓
    Aide à la décision opérationnelle

## Dashboard & KPI

- Cartographie des zones à risque.
- Analyse des départs de feu et des surfaces brûlées.
- Indicateurs météorologiques.
- Analyse géographique et temporelle.
- Simulation des stratégies d’intervention.


## Équipe projet

| Membre | Rôle |
|---|---|
| Menad Ouassim | Chef de projet |
| Ahmed Mokni | Responsable sources |
| Nessrine Bouzrina | Responsable qualité et conformité |
| Yassine El Karimi | Responsable pipeline et modèle |
