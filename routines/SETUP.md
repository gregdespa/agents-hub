# Mise en place des routines

Les huit agents de hapaxio sont des routines Claude Code créées à la main sur claude.ai, sur l'abonnement de
Grégoire (aucune API facturée). Ce guide se suit une fois, routine par routine. Claude Code ne peut pas le
faire à ta place : générer les jetons, autoriser les connecteurs et renseigner Vercel sont des actions
manuelles.

## Avant de commencer

- L'app est déployée sur Vercel et la base Supabase est migrée, avec le compte propriétaire créé (voir le
  README, « Mise en production »).
- Les prompts sont à jour : `node routines/build.ts` (régénère `routines/dist/<slug>.txt`).
- Dans `/settings`, renseigne ce que les agents ne doivent pas inventer : identité d'expéditeur, liste VIP,
  plateformes sociales, zones cibles, CV de référence, critères de stage, objectifs nutrition et sport.

## 1. Connecteurs (une fois pour toutes)

Sur claude.ai/customize/connectors :

| Connecteur | Pour | Réglage |
| --- | --- | --- |
| Supabase | les huit routines | Autoriser l'organisation qui contient le projet `hapaxio`. Si le connecteur propose de limiter à un projet, choisir `hapaxio`. |
| Gmail | jarvis, leads | Autoriser la recherche, la lecture et la création de brouillons. Dans chaque routine, désactiver les outils d'envoi, de suppression et de libellés si l'interface le permet ; sinon le prompt l'interdit (règle commune n°10). |
| Lusha | leads | Autoriser ; vérifier le solde de crédits. |
| Agenda (à choisir, par exemple Google Calendar) | jarvis | Lecture seule si possible. Jarvis ne modifie jamais l'agenda : il propose des créneaux dans `/inbox`. |

## 2. Environnements cloud

Les routines tournent dans un environnement Claude Code dont le réseau est filtré.

| Environnement | Réseau | Utilisé par |
| --- | --- | --- |
| `hapaxio` | accès par défaut | jarvis, veille, leads, stage, social, sport |
| `hapaxio-cloudinary` | accès par défaut + domaine autorisé `res.cloudinary.com` | nutrition, livres |

Sans `res.cloudinary.com`, la routine nutrition ne peut pas télécharger les photos (test de faisabilité 1(c)).
Si la veille ou le stage n'arrivent pas à lire certaines pages, ajouter leurs domaines (voir l'en-tête de
`routines/veille.md` et `routines/stage.md`).

**Plan B seulement** (connecteur Supabase indisponible dans les routines) : ajouter à ces environnements les
variables `HAPAXIO_URL` (URL publique de l'app, sans `/` final) et `HAPAXIO_INGEST_SECRET` (même valeur que
`INGEST_SECRET` sur Vercel), et autoriser le domaine de l'app dans le réseau. Voir
`routines/common-rules.md`, « Plan B ».

## 3. Créer une routine (à répéter pour chaque agent)

1. Ouvrir claude.ai/code/routines, **New routine**. Nom = le slug de l'agent (`jarvis`, `veille`…).
2. **Prompt** : coller tout le contenu de `routines/dist/<slug>.txt` (`pbcopy < routines/dist/jarvis.txt`
   sur Mac). Ne pas coller le fichier `.md` : il manquerait les règles communes.
3. **Modèle** : celui du tableau ci-dessous.
4. **Dépôt** : aucun (sauf `social`, facultatif : le dépôt hapaxio pour lire les commits de la semaine).
5. **Environnement** : celui du tableau de la section 2.
6. **Connecteurs** : uniquement ceux du tableau ; retirer tous les autres.
7. **Déclencheurs** :
   - horaire : les heures du tableau, en Europe/Paris. Si l'interface demande une expression cron, utiliser
     celle du tableau et vérifier le fuseau affiché ; si elle est en UTC, convertir (07:30 à Paris = 05:30 UTC
     en été, 06:30 UTC en hiver) et revérifier après chaque changement d'heure ;
   - API : ajouter le déclencheur API, puis **Generate token**. L'URL et le jeton ne s'affichent qu'une fois.
8. **Vercel** (Project > Settings > Environment Variables, environnement Production, valeur marquée
   *Sensitive*) : `ROUTINE_URL_<SLUG>` = l'URL du déclencheur, `ROUTINE_TOKEN_<SLUG>` = le jeton
   (slug en majuscules : `ROUTINE_URL_JARVIS`, `ROUTINE_TOKEN_NUTRITION`…). Redéployer pour les prendre en compte.
   Ne colle jamais un jeton dans une conversation, un ticket ou le dépôt.
9. **Lien dans le registre** (facultatif, SQL Editor de Supabase) :
   `update public.agents set routine_ref = '<URL de la page de la routine>' where slug = '<slug>';`
10. **Tester** : dans `/agents`, « Lancer maintenant ». La demande passe en `sent` avec un lien de session ;
    à la fin de la session, une ligne apparaît dans les exécutions de l'agent (`agent_runs`).

## 4. Réglages par routine

| Routine | Déclencheurs horaires (Europe/Paris) | API | Connecteurs | Environnement | Modèle |
| --- | --- | --- | --- | --- | --- |
| `jarvis` | `30 7 * * *` (07:30) et `30 21 * * *` (21:30) | oui : « Demande à Jarvis », « Lancer maintenant » | Supabase, Gmail restreint, agenda | `hapaxio` | Opus |
| `veille` | `0 7 * * *` (07:00 ; digest le dimanche dans la même exécution) | oui : « Lancer maintenant » | Supabase | `hapaxio` | Sonnet |
| `leads` | `0 8 * * 1` (lundi 08:00) | oui : demande libre, « Lancer maintenant » | Supabase, Gmail restreint, Lusha | `hapaxio` | Sonnet |
| `stage` | `0 8 * * *` (08:00 ; point le vendredi dans la même exécution) | oui : candidature précise, « Lancer maintenant » | Supabase | `hapaxio` | Opus |
| `social` | `0 18 * * 0` (dimanche 18:00) | oui : post précis, « Lancer maintenant » | Supabase | `hapaxio` | Opus |
| `nutrition` | `0 17 * * 0` (dimanche 17:00, bilan) | oui : chaque photo (et relance du cron) | Supabase | `hapaxio-cloudinary` | Sonnet |
| `sport` | `0 19 * * 0` (dimanche 19:00, plan et bilan) | oui : après chaque séance, « Lancer maintenant » | Supabase | `hapaxio` | Sonnet |
| `livres` | `30 6 * * *` (06:30) | oui : chaque livre ajouté, « Lancer maintenant » | Supabase | `hapaxio-cloudinary` | Opus |

Les expressions cron sont celles du registre (`public.agents.schedule_cron`, rempli par
`private.bootstrap_owner`) : la page `/agents` s'en sert pour afficher le prochain passage.

## 5. Répartition des horaires

| Heure | Lundi | Mardi à samedi | Dimanche |
| --- | --- | --- | --- |
| 06:30 | livres | livres | livres |
| 07:00 | veille | veille | veille (+ digest) |
| 07:30 | jarvis (matin) | jarvis (matin) | jarvis (matin) |
| 08:00 | stage, leads | stage (+ point le vendredi) | stage |
| 17:00 | | | nutrition (bilan) |
| 18:00 | | | social |
| 19:00 | | | sport (plan et bilan) |
| 21:30 | jarvis (soir) | jarvis (soir) | jarvis (soir, avec la semaine) |

- **Intervalle minimal d'une heure** entre deux exécutions planifiées d'une même routine : la seule routine à
  deux horaires (jarvis) les a à 14 heures d'écart.
- **Ordre voulu** : livres (06:30) et veille (07:00) écrivent avant le briefing de Jarvis (07:30) ; le bilan
  nutrition (17:00) précède le bilan sport (19:00), qui lit les moyennes nutrition ; Jarvis reprend les bilans de
  la semaine le dimanche soir.
- Le lundi à 08:00, stage et leads tournent en même temps : ce sont deux routines distinctes, la limite ne
  s'applique pas entre elles. Pour étaler l'usage, on peut décaler leads à 09:00 ; dans ce cas, mettre à jour
  le registre :
  `update public.agents set schedule_cron = array['0 9 * * 1'], schedule_label = 'Lundi 09:00' where slug = 'leads';`
- **Déclenchements HTTP** : 30 par heure et par routine au maximum. Le serveur compte les envois
  (`fire_requests`), regroupe les photos de repas envoyées dans la même minute et rejoue les demandes refusées
  (cron `/api/cron/tick`).

## 6. Entretien

- **Modifier un prompt** : éditer `routines/<slug>.md` ou `routines/common-rules.md`, lancer
  `node routines/build.ts`, recoller `routines/dist/<slug>.txt` dans la routine, committer les deux.
- **Jeton exposé** (conversation, capture, dépôt) : sur la routine, régénérer le jeton (*Generate token*), mettre à
  jour `ROUTINE_TOKEN_<SLUG>` sur Vercel, redéployer. L'ancien jeton ne doit plus servir.
- **Désactiver un agent** : interrupteur dans `/agents` (le serveur refuse alors de le déclencher) et mettre la
  routine en pause sur claude.ai pour arrêter les exécutions planifiées.
- **Suivi** : `/agents` montre les dernières exécutions et les erreurs ; une routine en panne crée une
  notification `important` reprise dans le briefing.
