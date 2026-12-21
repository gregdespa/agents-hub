/**
 * agents-hub : passerelle Gmail et Google Agenda pour UN compte Google.
 *
 * À coller dans https://script.google.com (Nouveau projet) avec le compte Google concerné, puis :
 * Déployer > Nouveau déploiement > type « Application Web » > Exécuter en tant que : Moi >
 * Qui a accès : Tout le monde > Déployer, autoriser, et copier l'URL qui finit par /exec dans l'app.
 *
 * Le jeton ci-dessous est propre à ce compte : sans lui, la passerelle répond « refusé ». Aucune suppression
 * n'est possible par cette passerelle. Les envois et créations ne sont appelés par l'app qu'après ta validation.
 */
const TOKEN = "__TOKEN__";
const MAX = 25;

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return out({ ok: false, error: "requête illisible" });
  }
  if (!req || req.token !== TOKEN) return out({ ok: false, error: "refusé" });
  try {
    const p = req.params || {};
    switch (req.action) {
      case "ping": return out({ ok: true, email: Session.getActiveUser().getEmail() });
      case "search": return out({ ok: true, items: search(p) });
      case "read": return out({ ok: true, item: read(p) });
      case "draft": return out({ ok: true, id: draft(p) });
      case "send": return out({ ok: true, id: send(p) });
      case "cal_list": return out({ ok: true, items: calList(p) });
      case "cal_create": return out({ ok: true, id: calCreate(p) });
      case "cal_update": return out({ ok: true, id: calUpdate(p) });
      default: return out({ ok: false, error: "action inconnue" });
    }
  } catch (err) {
    return out({ ok: false, error: String(err && err.message || err) });
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function summary(m) {
  return {
    id: m.getId(), thread: m.getThread().getId(), from: m.getFrom(), to: m.getTo(), subject: m.getSubject(),
    date: m.getDate().toISOString(), unread: m.isUnread(), snippet: m.getPlainBody().slice(0, 300),
  };
}

function search(p) {
  const limit = Math.min(Number(p.limit) || 10, MAX);
  const threads = GmailApp.search(p.query || "in:inbox", 0, limit);
  return threads.map(function (t) { const ms = t.getMessages(); return summary(ms[ms.length - 1]); });
}

function read(p) {
  const m = GmailApp.getMessageById(p.id);
  if (!m) throw new Error("message introuvable");
  const s = summary(m);
  s.body = m.getPlainBody().slice(0, 20000);
  return s;
}

function draft(p) {
  if (p.reply_to_id) {
    const m = GmailApp.getMessageById(p.reply_to_id);
    return m.createDraftReply(p.body || "").getId();
  }
  return GmailApp.createDraft(p.to, p.subject || "", p.body || "").getId();
}

function send(p) {
  if (p.reply_to_id) {
    const m = GmailApp.getMessageById(p.reply_to_id);
    m.reply(p.body || "");
    return p.reply_to_id;
  }
  GmailApp.sendEmail(p.to, p.subject || "", p.body || "");
  return "envoyé";
}

function calList(p) {
  const from = new Date(p.from), to = new Date(p.to);
  const items = [];
  CalendarApp.getAllCalendars().forEach(function (c) {
    if (c.isHidden()) return;
    c.getEvents(from, to).slice(0, 100).forEach(function (ev) {
      items.push({
        id: ev.getId(), calendar: c.getName(), title: ev.getTitle(), start: ev.getStartTime().toISOString(),
        end: ev.getEndTime().toISOString(), all_day: ev.isAllDayEvent(), location: ev.getLocation(),
      });
    });
  });
  return items.sort(function (a, b) { return a.start < b.start ? -1 : 1; });
}

function calCreate(p) {
  const opts = { description: p.description || "", location: p.location || "" };
  if (p.attendees && p.attendees.length) { opts.guests = p.attendees.join(","); opts.sendInvites = true; }
  return CalendarApp.getDefaultCalendar().createEvent(p.title, new Date(p.start), new Date(p.end), opts).getId();
}

function calUpdate(p) {
  const ev = CalendarApp.getEventById(p.event_id);
  if (!ev) throw new Error("événement introuvable");
  if (p.title) ev.setTitle(p.title);
  if (p.start && p.end) ev.setTime(new Date(p.start), new Date(p.end));
  if (p.location !== undefined) ev.setLocation(p.location);
  if (p.description !== undefined) ev.setDescription(p.description);
  return ev.getId();
}
