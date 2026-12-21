# Tunnel Cloudflare

Le tunnel est géré depuis le tableau de bord (Zero Trust › Networks › Tunnels) : le conteneur `cloudflared`
reçoit seulement `CLOUDFLARE_TUNNEL_TOKEN`. Aucun port n'est ouvert sur le VPS.

Routes publiques du tunnel :

| Nom d'hôte              | Service                     | Protection                           |
|-------------------------|-----------------------------|--------------------------------------|
| `hub.<domaine>`         | `http://orchestrator:8000`  | Application Cloudflare Access (e-mail de Grégoire uniquement) |
| `kg.<domaine>`          | `http://mcp:8800`           | Tokens MCP (routines de nuit) ; Access en mode « service token » en option |

Côté orchestrateur, renseigner `CF_ACCESS_TEAM_DOMAIN` (ex. `moncompte.cloudflareaccess.com`) et `CF_ACCESS_AUD`
(Application Audience Tag) : chaque requête de la web app est alors vérifiée (signature JWT, audience, émetteur)
en plus du filtrage de Cloudflare. L'app installée (PWA) passe par la même application Access : le manifeste est
chargé avec `crossorigin="use-credentials"` pour que le cookie de session l'accompagne.

Le serveur MCP doit rester joignable par les routines de nuit et par les connecteurs claude.ai (qui appellent
depuis les serveurs d'Anthropic, par `kg.<domaine>/c/<MCP_TOKEN_CLAUDE>/mcp`) : ne pas le mettre derrière une
politique Access, sinon ni les routines ni claude.ai ne pourront plus s'authentifier.

## Extension Chrome Autofill

L'extension appelle `hub.<domaine>/extension/*` depuis le navigateur, sans session Access. Créer un service token
(Zero Trust › Access › Service Auth), puis ajouter à l'application `hub.<domaine>` une politique **Service Auth**
qui l'accepte. L'extension envoie `CF-Access-Client-Id` et `CF-Access-Client-Secret` ; l'orchestrateur vérifie
ensuite `EXTENSION_TOKEN`.

