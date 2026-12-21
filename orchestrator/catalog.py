"""Intégrations que l'on branche depuis la page « Connecteurs » de l'app.

Chaque intégration liste les variables d'environnement qu'elle demande. Les valeurs saisies dans l'app sont
gardées dans la base d'état de l'orchestrateur (volume Docker, sur ton serveur) et passent avant le fichier .env.
Les secrets ne sont jamais renvoyés en entier à l'interface.
"""

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Field_:
    env: str
    label: str
    secret: bool = True
    placeholder: str = ""


@dataclass(frozen=True)
class Integration:
    id: str
    name: str
    description: str
    fields: tuple[Field_, ...]
    help: str = ""
    link: str = ""
    connector: str = ""  # nom dans connectors.yaml, ou "" pour un outil intégré
    builtin: str = ""  # nom de l'outil intégré, pour l'état « actif »
    tags: tuple[str, ...] = field(default_factory=tuple)


INTEGRATIONS: tuple[Integration, ...] = (
    Integration(
        id="mistral",
        name="Mistral",
        description="Le modèle des agents, la recherche web, la dictée vocale et la lecture des PDF.",
        fields=(Field_("MISTRAL_API_KEY", "Clé API", placeholder="clé de la console Mistral"),),
        help="Console Mistral, section API keys. Fixe aussi une limite de dépense dans la console.",
        link="https://console.mistral.ai/api-keys",
        builtin="web_search",
    ),
    Integration(
        id="postzen",
        name="PostZen",
        description="Instagram (DM, commentaires) et LinkedIn (publication, statistiques). Toute publication ou "
        "réponse passe par ta validation.",
        fields=(Field_("POSTZEN_API_KEY", "Clé API", placeholder="pzn_live_…"),),
        help="PostZen, Settings, API keys.",
        link="https://postzen.dev",
        connector="postzen",
    ),
    Integration(
        id="composio",
        name="Mails et agenda (Composio)",
        description="Gmail, Google Agenda et LinkedIn, avec toutes les boîtes connectées. L'agent lit librement ; "
        "envoyer un mail, créer un événement ou publier demande ta validation ; les suppressions sont refusées.",
        fields=(
            Field_("COMPOSIO_API_KEY", "Clé API (x-consumer-api-key)"),
            Field_(
                "COMPOSIO_MCP_URL",
                "URL MCP de la session",
                secret=False,
                placeholder="https://connect.composio.dev/mcp",
            ),
        ),
        help="Composio Connect, Settings, Sessions & API Key : copie la clé (elle commence par ck_) et l'URL MCP de "
        "Composio Connect. Les boîtes se connectent dans le tableau de bord, une par compte.",
        link="https://dashboard.composio.dev",
        connector="composio",
    ),
    Integration(
        id="outlook",
        name="Outlook (app Microsoft)",
        description="Identifiant de ton app Microsoft, une seule fois : il permet ensuite d'ajouter autant de comptes "
        "Outlook que tu veux (carte « Comptes mail et agenda »).",
        fields=(
            Field_(
                "OUTLOOK_CLIENT_ID", "Application (client) ID", secret=False, placeholder="xxxxxxxx-xxxx-…"
            ),
        ),
        help="Portail Azure, App registrations, New registration : « Accounts in any organizational directory and "
        "personal Microsoft accounts », sans URI de redirection. Puis Authentication, « Allow public client flows » "
        "sur Yes. Copie l'Application (client) ID.",
        link="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade",
    ),
    Integration(
        id="github",
        name="GitHub",
        description="Lecture seule de tes dépôts, issues, pull requests et exécutions.",
        fields=(Field_("GITHUB_PAT", "Jeton d'accès", placeholder="github_pat_…"),),
        help="Jeton fine-grained en lecture seule : Contents, Issues, Pull requests et Actions en « Read ».",
        link="https://github.com/settings/personal-access-tokens/new",
        connector="github",
    ),
    Integration(
        id="whatsapp",
        name="WhatsApp (WAHA)",
        description="Lecture des conversations et réponses validées. Non officiel : le numéro peut être banni, "
        "préfère un numéro secondaire.",
        fields=(
            Field_("WAHA_URL", "URL du serveur WAHA", secret=False, placeholder="http://waha:3000"),
            Field_("WAHA_API_KEY", "Clé API WAHA"),
        ),
        help="Demande de lancer le service avec le profil whatsapp (infra/deploy.sh --profile whatsapp), puis de "
        "scanner le QR code.",
        builtin="whatsapp_list_chats",
    ),
    Integration(
        id="browser",
        name="Navigateur des agents",
        description="Un navigateur sans interface pour lire des pages web (lecture seule, aucun clic).",
        fields=(
            Field_("BROWSER_MCP_URL", "URL MCP", secret=False, placeholder="http://playwright:8931/mcp"),
        ),
        help="Lance le service avec le profil browser (infra/deploy.sh --profile browser).",
        connector="browser",
    ),
    Integration(
        id="database",
        name="Base de données hapaxio",
        description="Accès SQL aux données des agents repris de hapaxio, par un rôle restreint.",
        fields=(Field_("AGENT_DATABASE_URL", "URL de connexion", placeholder="postgresql://…"),),
        help="URL du pooler Supabase avec le rôle hapaxio_agent, jamais le rôle propriétaire.",
        builtin="sql",
    ),
)

BY_ID = {i.id: i for i in INTEGRATIONS}
ALL_VARS = {f.env for i in INTEGRATIONS for f in i.fields}
