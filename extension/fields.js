// Schéma du profil + règles de détection des champs.
// Partagé par content.js (remplissage) et options.html (édition).

const HAPAXIO_FIELDS = [
  { key: "first_name", label: "Prénom", group: "Identité" },
  { key: "last_name", label: "Nom", group: "Identité" },
  { key: "email", label: "Email", group: "Identité" },
  { key: "phone", label: "Téléphone (format international)", group: "Identité" },
  { key: "city", label: "Ville / Localisation", group: "Identité" },
  { key: "country", label: "Pays", group: "Identité" },
  { key: "linkedin", label: "URL LinkedIn", group: "Liens" },
  { key: "github", label: "URL GitHub", group: "Liens" },
  { key: "portfolio", label: "Site perso / portfolio", group: "Liens" },
  { key: "school", label: "École / université", group: "Études" },
  { key: "degree", label: "Diplôme préparé", group: "Études" },
  { key: "major", label: "Spécialité", group: "Études" },
  { key: "graduation_year", label: "Année de diplomation", group: "Études" },
  { key: "current_company", label: "Entreprise actuelle / dernière", group: "Expérience" },
  { key: "current_title", label: "Poste actuel / dernier", group: "Expérience" },
  { key: "start_date", label: "Date de début dispo (ex. 2027-05-04)", group: "Stage" },
  { key: "end_date", label: "Date de fin (ex. 2027-08-28)", group: "Stage" },
  { key: "work_authorization", label: "Autorisation de travail (texte libre)", group: "Stage" },
  { key: "requires_sponsorship", label: "Besoin d'un sponsor visa ? (Yes / No)", group: "Stage" },
  { key: "how_heard", label: "Comment as-tu connu l'offre ? (ex. LinkedIn)", group: "Stage" },
  { key: "cover_letter", label: "Lettre / message de motivation par défaut", group: "Textes", textarea: true },
  { key: "about_me", label: "Tout sur moi — l'agent Mistral lit tout ce bloc (parcours, expériences, projets, compétences, langues, objectifs, anecdotes…)", group: "Tout sur moi (pour l'agent)", textarea: true, big: true }
];

// Ordre important : la première règle qui matche gagne.
// `ex` = mots qui invalident la règle (évite "company name" -> nom).
const HAPAXIO_RULES = [
  { key: "first_name", re: /first.?name|given.?name|pr[ée]nom|\bfname\b/ },
  { key: "last_name", re: /last.?name|family.?name|surname|nom de famille|\blname\b|^nom\b/ },
  { key: "full_name", re: /full.?name|\bname\b|nom complet|^nom$/, ex: /company|employer|school|university|referr|recruiter|user.?name|manager/ },
  { key: "email", re: /e-?mail|courriel/ },
  { key: "phone", re: /phone|mobile|t[ée]l[ée]phone|\btel\b/ },
  { key: "linkedin", re: /linkedin/ },
  { key: "github", re: /github/ },
  { key: "portfolio", re: /portfolio|website|personal site|site web|site perso|other (url|link)/ },
  { key: "sponsorship", re: /sponsor/ },
  { key: "work_authorization", re: /authori[sz]ed to work|work authori[sz]ation|legally (allowed|eligible)/ },
  { key: "start_date", re: /start date|earliest start|available (to|from)|availability|disponibilit|date de d[ée]but/ },
  { key: "end_date", re: /end date|date de fin/ },
  { key: "graduation_year", re: /graduat|diplomation|year of completion|expected completion/ },
  { key: "school", re: /school|university|universit[ée]|college|institution|[ée]cole/ },
  { key: "degree", re: /degree|dipl[ôo]me/ },
  { key: "major", re: /major|field of study|discipline|sp[ée]cialit/ },
  { key: "current_title", re: /current (job )?title|job title|current role|poste actuel/ },
  { key: "current_company", re: /current company|current employer|entreprise actuelle|most recent (company|employer)|^company$/ },
  { key: "how_heard", re: /how did you hear|hear about|comment avez.?vous connu|where did you find/ },
  { key: "country", re: /\bcountry\b|\bpays\b/ },
  { key: "city", re: /\bcity\b|\bville\b|location|localisation|where are you (based|located)|current address/ },
  { key: "cover_letter", re: /cover letter|lettre de motivation|anything else|additional information|why (do you want|are you interested)/, textareaOnly: true }
];

const HAPAXIO_AUTOCOMPLETE = {
  "given-name": "first_name",
  "family-name": "last_name",
  "name": "full_name",
  "email": "email",
  "tel": "phone",
  "tel-national": "phone",
  "country": "country",
  "country-name": "country",
  "address-level2": "city",
  "organization": "current_company",
  "organization-title": "current_title",
  "url": "portfolio"
};

function hapaxioValueFor(key, p) {
  if (key === "full_name") return [p.first_name, p.last_name].filter(Boolean).join(" ");
  if (key === "sponsorship") return p.requires_sponsorship;
  return p[key];
}
