# Déploiement sur le VPS Oracle

Cible : Oracle Cloud « Always Free », instance Ampere A1 (arm64), 4 OCPU, 24 Go, Ubuntu 24.04.
Aucun port entrant hors SSH : tout le trafic passe par le tunnel Cloudflare.

## 1. Serveur

```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install ufw fail2ban git
sudo ufw default deny incoming && sudo ufw allow OpenSSH && sudo ufw enable
# SSH par clé uniquement : PasswordAuthentication no dans /etc/ssh/sshd_config, puis sudo systemctl restart ssh
curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker $USER   # se reconnecter ensuite
sudo git clone <dépôt> /opt/agents-hub && sudo chown -R $USER /opt/agents-hub
```

Dans la console Oracle, laisser la liste de sécurité du sous-réseau fermée (seul le port 22 entrant).

## 2. Configuration

```bash
cd /opt/agents-hub && cp .env.example .env && chmod 600 .env
python3 -c "import secrets; [print(secrets.token_urlsafe(40)) for _ in range(5)]"   # tokens MCP, orchestrateur, Neo4j
```

Renseigner `.env` ; les connecteurs sans variable restent désactivés (visible dans la page Agents).

## 3. Lancement

```bash
infra/deploy.sh                                     # neo4j, ollama (+ bge-m3), mcp, orchestrator, cloudflared
infra/deploy.sh --profile browser --profile whatsapp  # avec Playwright et WAHA
```

WhatsApp : `docker compose --env-file ../.env logs -f waha` affiche le QR après la création de la session
(`curl -X POST -H "X-Api-Key: $WAHA_API_KEY" http://waha:3000/api/sessions/start -d '{"name":"default"}'` depuis
le réseau Docker). **WAHA n'est pas officiel : WhatsApp peut bannir le numéro.** Utiliser de préférence un numéro
secondaire ; les agents ne font jamais de premier contact ni d'envoi groupé.

## 4. Cloudflare

Voir `cloudflared/README.md` : tunnel, application Access sur `hub.<domaine>`, route `kg.<domaine>` pour les
routines de nuit.

## 5. App sur le téléphone et notifications

1. `uv run python infra/vapid_keys.py`, puis copier les trois lignes `VAPID_*` dans `.env` et relancer.
2. Ouvrir `https://hub.<domaine>` sur le téléphone, se connecter (Cloudflare Access).
3. Installer l'app : sur iPhone, Partager puis « Sur l'écran d'accueil » (obligatoire pour les notifications sur iOS) ;
   sur Android, menu puis « Installer l'application ».
4. Ouvrir l'app depuis l'icône, toucher la cloche, puis « Activer les notifications ».

Notifications envoyées : validation demandée, exécution planifiée terminée ou en échec, brief du matin (BRIEF_TIME),
alerte de coût. Les résultats des agents et le brief arrivent aussi dans la conversation « Boîte de réception ».

## 6. Routines de nuit

Elles tournent sur l'abonnement de Grégoire, hors de l'app, qui n'appelle que Mistral.
Sans elles, l'ingestion de secours par Mistral (`crontab.txt`) prend le relais après 48 h.

Connecteur MCP personnalisé : `https://kg.<domaine>/mcp`, en-tête `Authorization: Bearer <MCP_TOKEN_WRITE>`.

| Routine | Heure (Paris) | Prompt |
|---|---|---|
| Ingestion | 03:00 | `routines/ingestion.md` |
| Consolidation et brief | 05:30 | `routines/consolidation.md` |

Si l'ingestion ne passe pas pendant 48 h, la tâche cron de secours (`crontab.txt`) la fait avec Mistral.

## 7. Observabilité

ClickHouse Cloud : exécuter `clickhouse/llm_calls.sql`, puis renseigner `CLICKHOUSE_*`. Vues : `v_cost_by_day`,
`v_large_share`, `v_kg_latency`, `v_errors`. L'alerte de coût arrive dans l'app à 70 % du plafond mensuel Mistral ;
une limite de dépense dans la console Mistral reste la barrière qui fait foi.

## 8. Sauvegardes

`backup/neo4j_backup.sh` chaque nuit (voir `crontab.txt`) : dump Neo4j vers Oracle Object Storage (`OCI_BUCKET`,
oci-cli configuré). Restauration : `neo4j-admin database load neo4j --from-path=/backups --overwrite-destination`
avec le service arrêté.
