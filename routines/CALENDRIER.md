# Qui fait quoi : routines de nuit et agents à la demande

**Règle.** Tout ce qui tourne à heure fixe (veille, récaps, recherche d'offres, envois planifiés) est une
**routine** de l'abonnement, hors de l'app. Les **agents** de l'app ne travaillent qu'**à la demande** : un
message dans le chat, le bouton « Lancer », ou une validation. Aucun agent n'a d'horaire.

## Routines (horaires de Paris)

| Heure | Routine | Remplace l'ancien horaire de l'agent |
|---|---|---|
| 03:00 | Ingestion (graphe) | n/a |
| 05:30 | Consolidation et brief du jour | n/a |
| 06:30 | Livres | livres, tous les jours |
| 07:00 | Veille | veille, tous les jours |
| 07:30 et 21:30 | Jarvis, point du matin et du soir | jarvis |
| 08:00 | Stage : nouvelles offres, envois préparés | stage, tous les jours (point hebdo le vendredi) |
| lundi 08:00 | Leads | leads |
| dimanche 17:00 | Nutrition | nutrition |
| dimanche 18:00 | Social | social |
| dimanche 19:00 | Sport | sport |

Les prompts d'origine de chaque thème sont dans `orchestrator/prompts/hapaxio/`. Une routine reprend le
sien, en remplaçant les accès à la base par les connecteurs de l'abonnement et par le graphe (`agent-hub`).

## Agents (à la demande)

Les douze agents restent disponibles dans le chat (`@stage`, `@veille`, …) pour poser une question, relancer
une tâche ou préparer une action à valider. Les actions qui partent à l'extérieur passent toujours par la
validation dans l'app.
