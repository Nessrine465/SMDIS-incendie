# SMDIS — Gestion des feux de forêt en Corse

**Projet Data, IA et simulation d'aide à la décision pour le SDIS de Corse-du-Sud.**

## Tableau de bord en ligne

[Ouvrir le tableau de bord Streamlit](https://smdis-incendie-dashboard.onrender.com)

## Présentation

SMDIS accompagne la préparation de la saison des feux 2027 en croisant des données historiques, météorologiques et territoriales. Le projet aide à identifier les risques, à comparer l'allocation des moyens et à améliorer la coordination des interventions. Il comprend un tableau de bord d'indicateurs et une simulation interactive des incendies.

## Problématique

Comment repérer les zones et périodes les plus exposées, répartir les moyens disponibles et définir les conditions de déclenchement d'un dispositif renforcé ?

## Objectifs

- Analyser les départs de feu et les facteurs de risque.
- Comparer des scénarios de couverture du territoire et d'engagement des moyens.
- Visualiser la propagation d'un incendie selon les conditions choisies.
- Présenter les résultats dans un tableau de bord clair pour soutenir la décision.

## Pipeline de données

Les sources historiques, météo et territoire passent par l'ingestion, le stockage brut, le nettoyage et les contrôles qualité, puis l'intégration dans un modèle consolidé. Ce modèle alimente les indicateurs, la simulation et le tableau de bord.

Les données sont documentées dans [`sources/fiches/`](sources/fiches/) et les choix de traitement dans [`docs/`](docs/). Les fichiers bruts volumineux ne sont pas inclus dans le dépôt.

## Organisation du dépôt

| Répertoire | Contenu |
| --- | --- |
| `docs/` | Analyses, modèle cible et méthodologie |
| `sources/fiches/` | Fiches de provenance des données |
| `pipeline/` et `data/` | Traitements et données intermédiaires |
| `sim/` | Modèle de propagation et calculs de couverture |
| `web/` | Carte et simulation 3D interactive |
| `dashboard/` | Application Streamlit et indicateurs |

## Équipe projet

| Membre | Rôle |
| --- | --- |
| Menad Ouassim | Chef de projet |
| Ahmed Mokni | Responsable sources de données |
| Nessrine Bouzrina | Responsable qualité et conformité |
| Yassine El Karimi | Responsable pipeline et modélisation |

> Les scénarios utilisent aussi des hypothèses sur les moyens et certains paramètres du feu. Les résultats servent à comparer des options, pas à guider une intervention réelle.
