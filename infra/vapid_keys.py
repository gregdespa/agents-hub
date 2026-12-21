"""Génère la paire de clés VAPID des notifications Web Push et affiche les lignes à mettre dans .env.

  uv run python infra/vapid_keys.py

À faire une seule fois : changer les clés désabonne tous les appareils (il faut réactiver les notifications).
La clé privée ne quitte jamais le serveur ; la clé publique est envoyée au navigateur pour l'abonnement.
"""

import base64

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


def b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def generate() -> tuple[str, str]:
    key = ec.generate_private_key(ec.SECP256R1())
    private = key.private_numbers().private_value.to_bytes(32, "big")
    public = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    return b64url(public), b64url(private)


if __name__ == "__main__":
    public, private = generate()
    print("# À ajouter dans .env :")
    print(f"VAPID_PUBLIC_KEY={public}")
    print(f"VAPID_PRIVATE_KEY={private}")
    print("VAPID_SUBJECT=mailto:<ton adresse>")
