# ⚡ Hapaxio Autofill

Extension Chrome qui remplit les formulaires de candidature en un clic à partir de ton profil, avec l'aide des agents d'agents-hub.

## Ce qu'elle fait

- Détecte automatiquement une page de candidature (email + plusieurs champs, ou upload de CV) et affiche un bouton **« ⚡ Remplir avec Hapaxio »** en bas à droite.
- Remplit : identité, email, téléphone, LinkedIn, GitHub, portfolio, école, diplôme, dates de stage, sponsorship (boutons Yes/No), lettre de motivation, etc.
- Joint ton **CV** automatiquement dans le champ « Resume / CV ».
- **N'écrase jamais** un champ déjà rempli. Les champs remplis sont entourés en vert, les champs obligatoires restants en orange. Elle ne clique **jamais** sur « Submit » : tu relis et tu envoies toi-même.
- **Réponses perso** : mot-clé → réponse (ex. « why » → ton paragraphe de motivation).
- **✨ Ask Mistral** : à côté de chaque champ que l'extension ne sait pas remplir, un bouton orange demande la réponse à agents-hub (Mistral Large, Medium si le plafond du jour est atteint). Il lit **tout ton profil** (dont le bloc « Tout sur moi »), ce que le knowledge graph sait de toi et l'offre affichée sur la page. Bouton « Ask Mistral (tout) » pour tout faire d'un coup, « ↻ Regénérer » pour une autre version. S'il n'a pas l'info, il ne l'invente pas et te dit ce qu'il lui manque. Les questions de diversité (genre, origine, handicap…) restent pour toi.
- Fonctionne avec Greenhouse, Lever, Ashby, Workable, Welcome to the Jungle et la plupart des formulaires classiques (y compris dans les iframes). Workday reste capricieux.
- Raccourci : **Alt+Shift+F**.

## Lien avec agents-hub

L'extension ne parle qu'à l'orchestrateur, par les routes `/extension/*` (`orchestrator/extension.py`), avec le
jeton `EXTENSION_TOKEN` (Bearer). Ce jeton n'ouvre que ces routes : ni le chat, ni les validations. Aucune clé
Mistral dans le navigateur.

| Route | Rôle |
| --- | --- |
| `GET/PUT /extension/profile` | Profil des formulaires, stocké dans la base SQLite de l'orchestrateur |
| `POST /extension/applications` | Candidature remplie (`applying`) ou envoyée (`applied`), jamais rétrogradée ; déposée comme épisode dans le graphe pour l'agent stage |
| `GET /extension/applications` | Liste des candidatures suivies |
| `POST /extension/ask` | « Ask Mistral » : profil + `search_context` du graphe + offre affichée ; coût compté dans le plafond Mistral |

## Installation

1. **Serveur** : dans `.env`, `EXTENSION_TOKEN=` (`openssl rand -hex 32`), puis relancer l'orchestrateur.
2. **Cloudflare Access** (si l'app est derrière Access) : Zero Trust > Access > Service Auth > créer un
   *service token*, puis ajouter à l'application `hub.<domaine>` une politique **Service Auth** qui l'autorise.
3. **Chrome** : `chrome://extensions` > *Mode développeur* > *Charger l'extension non empaquetée* > dossier `extension/`.
4. **Options** de l'extension : URL (`https://hub.<domaine>`), jeton, Client ID et Client Secret du service token > *Se connecter*.
5. Facultatif : copier `profile.example.js` en `profile.local.js` (ignoré par git) pour pré-remplir ton profil
   au premier lancement. Relis le bloc « Tout sur moi », ajoute ton CV (PDF, gardé en local), *Enregistrer*.

## Sécurité

- Le jeton et le service token sont gardés dans `chrome.storage.local` ; changer `EXTENSION_TOKEN` ou révoquer le
  service token coupe l'extension.
- Le CV reste dans le navigateur. L'extension ne clique jamais sur Submit.
- L'agent n'invente rien : sans l'information, il répond « il me manque… ». Les questions de diversité restent pour toi.

## Idées pour la v2

- Sauvegarder les bonnes réponses de Mistral comme « réponses perso » réutilisables.
- Vue « Candidatures » dans l'app (les données sont déjà dans `GET /extension/applications`).
