// Copier ce fichier en profile.local.js (ignoré par git) pour pré-remplir le profil au premier lancement.
self.LOCAL_ABOUT_ME = `## Profil
Prénom Nom, études, objectif, ce que tu cherches.

## Expériences
- …

## Projets
- …

## Compétences
…`;

self.LOCAL_DEFAULTS = {
  first_name: "",
  last_name: "",
  country: "France",
  about_me: self.LOCAL_ABOUT_ME
};
