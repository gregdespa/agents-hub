from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Modèles (Mistral uniquement)
    mistral_api_key: str = ""
    mistral_base_url: str = "https://api.mistral.ai/v1"
    mistral_small_model: str = "mistral-small-latest"  # routeur et demandes simples (Small 4)
    mistral_medium_model: str = "mistral-medium-latest"  # demandes moyennes (Medium 3.5, déprécié)
    mistral_large_model: str = "mistral-large-4-0"  # demandes difficiles (Large 4)
    mistral_search_model: str = "mistral-small-latest"  # modèle de l'outil web_search (Conversations API)
    mistral_transcribe_model: str = "voxtral-mini-latest"  # dictée vocale
    mistral_ocr_model: str = "mistral-ocr-latest"  # lecture des PDF partagés

    # Garde-fous de dépense Mistral (euros). Plafond atteint : Large redescend sur Medium.
    mistral_daily_cap_eur: float = 1.0
    mistral_monthly_cap_eur: float = 15.0
    usd_to_eur: float = 0.92
    alert_ratio: float = 0.7

    # Boucle d'agent
    chat_max_turns: int = 6
    max_output_tokens: int = 4000

    # Knowledge graph (serveur MCP)
    kg_mcp_url: str = "http://mcp:8800/mcp"
    mcp_token_read: str = ""
    mcp_token_episode: str = ""

    # Fichiers
    agents_dir: Path = ROOT / "agents"
    prompts_dir: Path = ROOT / "prompts"
    connectors_file: Path = ROOT / "connectors.yaml"
    state_db: Path = Path("data/state/orchestrator.db")

    # Accès à l'API
    orchestrator_token: str = ""  # Bearer pour les scripts et l'accès hors Cloudflare
    cf_access_team_domain: str = ""  # ex. moncompte.cloudflareaccess.com
    cf_access_aud: str = ""
    extension_token: str = ""  # Bearer de l'extension Chrome Autofill (routes /extension/*)

    # Planification des agents (désactivée par défaut pour ne pas doubler hapaxio)
    scheduler_enabled: bool = False
    timezone: str = "Europe/Paris"

    # Brief du matin : notification et message dans la Boîte de réception (même sans SCHEDULER_ENABLED)
    brief_time: str = "07:00"
    # Brief préparé par la routine de 5h30 (synthèse brief:<date>). true : à défaut de synthèse, ou en
    # complément, un agent Mistral le prépare (coûte des jetons Mistral) ; false par défaut.
    brief_live: bool = False

    # Notifications Web Push (clés générées par infra/vapid_keys.py)
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:admin@example.com"

    # Observabilité
    clickhouse_url: str = ""  # https://<host>:8443
    clickhouse_user: str = "default"
    clickhouse_password: str = ""
    clickhouse_database: str = "default"


@lru_cache
def get_settings() -> Settings:
    return Settings()
