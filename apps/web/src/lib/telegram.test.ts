import { describe, expect, it } from "vitest";
import {
  HELP_MESSAGE,
  MAX_MESSAGE_LENGTH,
  absoluteLink,
  escapeHtml,
  fitMessage,
  formatBriefing,
  formatMeal,
  formatNotification,
  formatToday,
  jarvisReply,
  mealReceivedReply,
  plainText,
  publicUrlProblem,
  routeUpdate,
  truncateText,
  type TelegramLinkState,
} from "./telegram";
import { linkCodeValid } from "./telegram-bot";

const SITE = "https://hapaxio.example.com";

// Vérifie qu'un message HTML est bien formé pour Telegram : balises équilibrées, pas de « < » nu.
function balanced(html: string): boolean {
  const stack: string[] = [];
  for (const m of html.matchAll(/<(\/?)([a-z]+)[^>]*>/g)) {
    if (m[1]) {
      if (stack.pop() !== m[2]) return false;
    } else stack.push(m[2]);
  }
  const withoutTags = html.replace(/<\/?[a-z]+(?:\s[^>]*)?>/g, "");
  return stack.length === 0 && !/[<>]/.test(withoutTags) && !/&(?!amp;|lt;|gt;|quot;)/.test(withoutTags);
}

describe("échappement", () => {
  it("échappe <, > et & (et \" pour les attributs)", () => {
    expect(escapeHtml(`<script>a & b</script> "x"`)).toBe("&lt;script&gt;a &amp; b&lt;/script&gt; &quot;x&quot;");
  });

  it("n'interprète pas le HTML écrit par un agent", () => {
    const html = formatNotification(
      { level: "urgent", title: "<b>faux</b> & co", body: '<a href="https://evil">clic</a>', link: null },
      SITE,
    );
    expect(html).toContain("&lt;b&gt;faux&lt;/b&gt; &amp; co");
    expect(html).not.toContain('href="https://evil"');
    expect(balanced(html)).toBe(true);
  });
});

describe("longueur", () => {
  it("tronque un texte sans couper un emoji", () => {
    expect(truncateText("abcdef", 4)).toBe("abc…");
    expect(truncateText("ok", 4)).toBe("ok");
    const t = truncateText("😀😀😀😀😀", 3);
    expect(t).toBe("😀😀…");
  });

  it("ramène un message long à 4096 caractères sans casser balises ni entités", () => {
    const html = `<b>Titre</b>\n<i>${"x &amp; y ".repeat(1000)}</i>`;
    const fitted = fitMessage(html);
    expect(fitted.length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
    expect(fitted.endsWith("…</i>")).toBe(true);
    expect(balanced(fitted)).toBe(true);
  });

  it("ne coupe pas au milieu d'une entité", () => {
    const fitted = fitMessage(`ab&amp;cd`, 6);
    expect(fitted).toBe("ab…");
  });

  it("laisse intact un message court", () => {
    expect(fitMessage("<b>ok</b>")).toBe("<b>ok</b>");
  });

  it("une notification au corps immense reste sous la limite", () => {
    const html = formatNotification({ level: "info", title: "T", body: "<>&".repeat(5000), link: "/inbox" }, SITE);
    expect(html.length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
    expect(balanced(html)).toBe(true);
  });
});

describe("liens", () => {
  it("rend absolu un chemin interne", () => {
    expect(absoluteLink("/inbox?x=1", SITE)).toBe(`${SITE}/inbox?x=1`);
    expect(absoluteLink("/inbox", null)).toBeNull();
  });

  it("garde une URL http(s), refuse le reste", () => {
    expect(absoluteLink("https://exemple.fr/a", SITE)).toBe("https://exemple.fr/a");
    expect(absoluteLink("javascript:alert(1)", SITE)).toBeNull();
    expect(absoluteLink("//evil.com/x", SITE)).toBeNull();
    expect(absoluteLink("inbox", SITE)).toBeNull();
    expect(absoluteLink(null, SITE)).toBeNull();
  });

  it("échappe les guillemets dans href", () => {
    const html = formatNotification({ level: "info", title: "T", body: null, link: 'https://a.fr/"x' }, SITE);
    expect(html).toContain('href="https://a.fr/%22x"');
  });

  it("signale une URL locale ou non https", () => {
    expect(publicUrlProblem("http://localhost:3000")).toMatch(/locale/);
    expect(publicUrlProblem("https://192.168.1.10")).toMatch(/locale/);
    expect(publicUrlProblem("http://hapaxio.example.com")).toMatch(/https/);
    expect(publicUrlProblem(null)).toMatch(/NEXT_PUBLIC_SITE_URL/);
    expect(publicUrlProblem("https://hapaxio.vercel.app")).toBeNull();
  });
});

describe("briefing", () => {
  const plan = {
    priorities: ["Finir la démo", "Appeler <Paul>", "Séance", "Quatrième ignorée"],
    blocks: [
      { start: "14:00", end: "15:00", title: "Démo" },
      { start: "9:00", end: "10:30", title: "Mails & tri" },
    ],
  };

  it("donne 3 priorités, le plan horaire trié et le lien vers /today", () => {
    const html = formatBriefing({ kind: "morning", date: "2026-10-21", content_md: "# Long texte", plan }, SITE);
    expect(html).toContain("<b>Briefing du matin</b>");
    expect(html).toContain("1. Finir la démo");
    expect(html).toContain("2. Appeler &lt;Paul&gt;");
    expect(html).not.toContain("Quatrième");
    expect(html.indexOf("09:00–10:30 · Mails &amp; tri")).toBeLessThan(html.indexOf("14:00–15:00 · Démo"));
    expect(html).toContain(`<a href="${SITE}/today">`);
    expect(html).not.toContain("Long texte");
    expect(balanced(html)).toBe(true);
  });

  it("sans plan, reprend un extrait du texte", () => {
    const html = formatBriefing(
      { kind: "evening", date: "2026-10-21", content_md: "## Bilan\n- **Fait** : [démo](https://x)\n- <rien>", plan: {} },
      null,
    );
    expect(html).toContain("<b>Bilan du soir</b>");
    expect(html).toContain("• Fait : démo");
    expect(html).toContain("&lt;rien&gt;");
    expect(html).not.toContain("<a ");
  });

  it("plainText retire la syntaxe Markdown courante", () => {
    expect(plainText("# Titre\n\n\n\n*a* et __b__ `c`")).toBe("Titre\n\na et b c");
  });
});

describe("notification", () => {
  it("affiche niveau, titre, corps et lien absolu", () => {
    const html = formatNotification(
      { level: "important", title: "Réponse de Jarvis", body: "Voici ta réponse.", link: "/today" },
      SITE,
    );
    expect(html).toBe(
      `<b>Important</b> · Réponse de Jarvis\n\nVoici ta réponse.\n\n<a href="${SITE}/today">Ouvrir</a>`,
    );
  });
});

describe("repas", () => {
  const base = {
    eaten_at: "2026-10-21T10:30:00Z",
    description: "Pâtes & poulet",
    kcal: 650,
    kcal_low: 500,
    kcal_high: 800,
    protein_g: 40,
    carbs_g: 70.25,
    fat_g: 18,
    confidence: 0.8,
    status: "analyzed" as const,
    user_correction: null,
  };

  it("donne la description, les kcal avec fourchette, les macros et le lien /health", () => {
    const html = formatMeal(base, SITE);
    expect(html).toContain("<b>Repas analysé</b> · 12:30");
    expect(html).toContain("Pâtes &amp; poulet");
    expect(html).toContain("<b>650 kcal</b> (500–800)");
    expect(html).toContain("Protéines 40 g · Glucides 70,3 g · Lipides 18 g");
    expect(html).not.toContain("peu sûre");
    expect(html).toContain(`<a href="${SITE}/health">Voir dans Santé</a>`);
    expect(balanced(html)).toBe(true);
  });

  it("signale une confiance inférieure à 0,6", () => {
    expect(formatMeal({ ...base, confidence: 0.4 }, SITE)).toContain("Estimation peu sûre");
  });

  it("la correction de l'utilisateur l'emporte", () => {
    const html = formatMeal({ ...base, confidence: 0.4, user_correction: { kcal: 700, description: "Pâtes" } }, SITE);
    expect(html).toContain("<b>700 kcal</b>\n");
    expect(html).not.toContain("(500–800)");
    expect(html).not.toContain("peu sûre");
  });
});

describe("aujourd'hui", () => {
  it("donne les priorités et les tâches 1 et 2", () => {
    const html = formatToday(
      {
        date: "2026-10-21",
        briefing: { plan: { priorities: ["A", "B"] } },
        tasks: [
          { title: "Urgent <1>", priority: 1, due_at: "2026-10-21T12:00:00Z" },
          { title: "Normale", priority: 2, due_at: null },
          { title: "Plus tard", priority: 3, due_at: null },
        ],
      },
      SITE,
    );
    expect(html).toContain("<b>Aujourd'hui</b>");
    expect(html).toContain("1. A\n2. B");
    expect(html).toContain("• <b>!</b> Urgent &lt;1&gt; (aujourd'hui 14:00)");
    expect(html).toContain("• Normale");
    expect(html).not.toContain("Plus tard");
    expect(html).toContain(`${SITE}/today`);
    expect(balanced(html)).toBe(true);
  });

  it("sans briefing ni tâche", () => {
    const html = formatToday({ date: "2026-10-21", briefing: null, tasks: [] }, null);
    expect(html).toContain("Pas encore de briefing aujourd'hui.");
    expect(html).toContain("Aucune tâche prioritaire ouverte.");
  });

  it("limite la liste des tâches", () => {
    const tasks = Array.from({ length: 40 }, (_, i) => ({ title: `T${i}`, priority: 2 as const, due_at: null }));
    const html = formatToday({ date: "2026-10-21", briefing: null, tasks }, SITE);
    expect(html).toContain("… et 25 autres");
  });
});

describe("réponses", () => {
  it("résultat du déclenchement de Jarvis", () => {
    expect(jarvisReply({ status: "sent" })).toMatch(/Transmis à Jarvis/);
    expect(jarvisReply({ status: "pending", reason: "Limite <horaire>" })).toContain("(Limite &lt;horaire&gt;)");
    expect(jarvisReply({ status: "refused", reason: "Agent désactivé" })).toBe("Demande refusée : Agent désactivé.");
    expect(jarvisReply({ status: "failed", reason: null })).toBe("Échec de l'envoi à Jarvis.");
  });

  it("résultat de l'envoi d'un repas", () => {
    expect(mealReceivedReply({ status: "coalesced" })).toBe("Repas reçu, analyse en cours.");
    expect(mealReceivedReply({ status: "failed" })).toMatch(/relancée automatiquement/);
  });

  it("l'aide est du HTML valide", () => {
    expect(balanced(HELP_MESSAGE)).toBe(true);
  });
});

describe("routage du webhook", () => {
  const CODE = "abcdefghijklmnopqrstuvwxyz012345";
  const unlinked: TelegramLinkState = { chat_id: null, link_code: CODE, codeValid: true };
  const linked: TelegramLinkState = { chat_id: 42, link_code: null, codeValid: false };
  const msg = (message: Record<string, unknown>, chatId = 42, type = "private") => ({
    update_id: 1,
    message: { message_id: 1, date: 1_792_000_000, chat: { id: chatId, type }, ...message },
  });

  it("lie le compte avec le bon code", () => {
    expect(routeUpdate(msg({ text: `/start ${CODE}` }, 7), unlinked)).toEqual({ kind: "link", chatId: 7 });
  });

  it("ignore un mauvais code, un code expiré ou un groupe", () => {
    expect(routeUpdate(msg({ text: "/start mauvaiscode1234567890" }, 7), unlinked)).toEqual({ kind: "ignore" });
    expect(routeUpdate(msg({ text: `/start ${CODE}` }, 7), { ...unlinked, codeValid: false })).toEqual({ kind: "ignore" });
    expect(routeUpdate(msg({ text: `/start ${CODE}` }, 7, "group"), unlinked)).toEqual({ kind: "ignore" });
    expect(routeUpdate(msg({ text: "/start" }, 7), { ...unlinked, link_code: null })).toEqual({ kind: "ignore" });
  });

  it("ignore tout autre chat que celui lié, sans réponse", () => {
    expect(routeUpdate(msg({ text: "salut" }, 99), linked)).toEqual({ kind: "ignore" });
    expect(routeUpdate(msg({ text: "/aide" }, 99), linked)).toEqual({ kind: "ignore" });
    expect(routeUpdate(msg({ text: "salut" }, 42), { chat_id: null, link_code: null, codeValid: false })).toEqual({
      kind: "ignore",
    });
  });

  it("ignore une mise à jour sans message ou illisible", () => {
    expect(routeUpdate({ update_id: 1 }, linked)).toEqual({ kind: "ignore" });
    expect(routeUpdate("n'importe quoi", linked)).toEqual({ kind: "ignore" });
  });

  it("commandes", () => {
    expect(routeUpdate(msg({ text: "/aujourdhui" }), linked)).toEqual({ kind: "today", chatId: 42 });
    expect(routeUpdate(msg({ text: "/today@hapaxio_bot" }), linked)).toEqual({ kind: "today", chatId: 42 });
    expect(routeUpdate(msg({ text: "/aide" }), linked)).toEqual({ kind: "help", chatId: 42 });
    expect(routeUpdate(msg({ text: "/inconnue" }), linked)).toEqual({ kind: "help", chatId: 42 });
    expect(routeUpdate(msg({ text: "/start" }), linked)).toEqual({ kind: "help", chatId: 42 });
  });

  it("photo : la plus grande taille, avec la légende", () => {
    const action = routeUpdate(
      msg({
        caption: "  Déjeuner  ",
        photo: [
          { file_id: "small", width: 90, height: 90, file_size: 1000 },
          { file_id: "big", width: 1280, height: 960, file_size: 90_000 },
          { file_id: "mid", width: 320, height: 240, file_size: 10_000 },
        ],
      }),
      linked,
    );
    expect(action).toEqual({
      kind: "photo",
      chatId: 42,
      fileId: "big",
      fileSize: 90_000,
      caption: "Déjeuner",
      sentAt: new Date(1_792_000_000 * 1000).toISOString(),
    });
  });

  it("document image accepté, autre document refusé", () => {
    expect(routeUpdate(msg({ document: { file_id: "doc", mime_type: "image/heic" } }), linked)).toMatchObject({
      kind: "photo",
      fileId: "doc",
      caption: null,
    });
    expect(routeUpdate(msg({ document: { file_id: "pdf", mime_type: "application/pdf" } }), linked)).toEqual({
      kind: "unsupported",
      chatId: 42,
    });
  });

  it("texte libre transmis à Jarvis, tronqué", () => {
    expect(routeUpdate(msg({ text: "  Décale ma séance  " }), linked)).toEqual({
      kind: "text",
      chatId: 42,
      text: "Décale ma séance",
    });
    const long = routeUpdate(msg({ text: "a".repeat(5000) }), linked);
    expect(long.kind === "text" && long.text.length).toBe(2000);
  });
});

describe("validité du code de liaison", () => {
  it("30 minutes après l'enregistrement", () => {
    const now = Date.parse("2026-10-21T10:00:00Z");
    expect(linkCodeValid("2026-10-21T09:45:00Z", now)).toBe(true);
    expect(linkCodeValid("2026-10-21T09:20:00Z", now)).toBe(false);
    expect(linkCodeValid(null, now)).toBe(false);
  });
});
