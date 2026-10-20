import type { Exercise } from "@hapaxio/shared/database";

// Saisie d'une séance « en deux lignes » :
//   ligne 1 : le type (« Haut du corps »)
//   ligne 2 : les exercices en format libre (« Squat 3x8 60kg, Pompes 3x12, Gainage 3x45s »)
// Formats compris : 3x8, 3×8, 3 x 8, 3 séries de 8, 3x8x60, 3x8@60, 8/8/6, 60kg, 60,5 kg, @60, 45s, 2min, 3x45s.

export type ExerciseSet = Exercise["sets"][number];

export type ParsedExercise = {
  exercise: Exercise;
  // Morceaux non compris, ignorés (affichés en aperçu pour que l'utilisateur corrige sa saisie).
  ignored: string[];
};

const MAX_SETS = 30;
const NUM = String.raw`\d+(?:\.\d+)?`;
const STOPWORDS = new Set(["à", "a", "@", "de", "avec", "et", "x", "pdc", "kg"]);

const RE_SETS_REPS_LOAD = new RegExp(String.raw`^(\d+)x(\d+)(?:x|@)(${NUM})(?:kg)?$`);
const RE_SETS_REPS = /^(\d+)x(\d+|max)$/;
const RE_SETS_DURATION = new RegExp(String.raw`^(\d+)x(${NUM})(s|sec|min|mn)$`);
const RE_REPS_LIST = /^\d+(?:\/\d+)+$/;
const RE_LOAD = new RegExp(String.raw`^(?:@(${NUM})(?:kg)?|(${NUM})kg)$`);
const RE_DURATION = new RegExp(String.raw`^(${NUM})(s|sec|min|mn)$`);
const RE_INT = /^\d+$/;

function normalize(text: string): string {
  return (
    text
      .replace(/[×*]/g, "x")
      // virgule décimale : 60,5 -> 60.5
      .replace(/(\d),(\d)/g, "$1.$2")
      // « 3 séries de 8 » -> 3x8
      .replace(/(\d+)\s*(?:s[ée]ries?|sets?)\s*(?:de\s+)?(\d+)/gi, "$1x$2")
      // « 12 reps », « 12 répétitions » -> 12
      .replace(/(\d+)\s*(?:reps?|r[ée]p(?:[ée]titions?)?s?)\b/gi, "$1")
      .replace(/(\d)\s*x\s*(\d|max)/gi, "$1x$2")
      .replace(/(\d)\s*@\s*(\d)/g, "$1@$2")
      .replace(/@\s+(\d)/g, "@$1")
      .replace(/(\d)\s*\/\s*(\d)/g, "$1/$2")
      .replace(/(\d)\s+(kg|s|sec|min|mn)\b/gi, "$1$2")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function toSeconds(value: number, unit: string): number {
  return Math.round(unit.startsWith("m") ? value * 60 : value);
}

function clampSets(n: number): number {
  return Math.max(1, Math.min(MAX_SETS, n));
}

export function parseExercise(segment: string): ParsedExercise | null {
  const text = normalize(segment);
  if (!text) return null;

  const nameParts: string[] = [];
  const ignored: string[] = [];
  let setCount: number | null = null;
  let reps: number | null = null;
  let repsList: number[] | null = null;
  let load: number | null = null;
  let duration: number | null = null;
  let quantitySeen = false;

  for (const token of text.split(" ")) {
    const t = token.toLowerCase();
    let m: RegExpMatchArray | null;

    if ((m = t.match(RE_SETS_REPS_LOAD))) {
      setCount = clampSets(Number(m[1]));
      reps = Number(m[2]);
      load = Number(m[3]);
    } else if ((m = t.match(RE_SETS_DURATION))) {
      setCount = clampSets(Number(m[1]));
      duration = toSeconds(Number(m[2]), m[3]);
    } else if ((m = t.match(RE_SETS_REPS))) {
      setCount = clampSets(Number(m[1]));
      reps = m[2] === "max" ? null : Number(m[2]);
    } else if (RE_REPS_LIST.test(t)) {
      repsList = t.split("/").map(Number).slice(0, MAX_SETS);
    } else if ((m = t.match(RE_LOAD))) {
      load = Number(m[1] ?? m[2]);
    } else if ((m = t.match(RE_DURATION))) {
      duration = toSeconds(Number(m[1]), m[2]);
    } else if (RE_INT.test(t) && quantitySeen === false && nameParts.length > 0) {
      // « Pompes 20 » : une série de 20
      reps = Number(t);
    } else {
      if (!quantitySeen) nameParts.push(token);
      else if (!STOPWORDS.has(t)) ignored.push(token);
      continue;
    }
    quantitySeen = true;
  }

  // « 3x8 Squat » : le nom vient après les quantités.
  if (nameParts.length === 0 && ignored.length > 0) nameParts.push(...ignored.splice(0));
  const name = nameParts.join(" ").replace(/[:\-–—]+$/, "").trim();
  if (!name) return null;

  const base: ExerciseSet = {};
  if (load !== null) base.load_kg = load;
  if (duration !== null) base.duration_s = duration;

  let sets: ExerciseSet[];
  if (repsList) {
    sets = repsList.map((r) => ({ reps: r, ...base }));
  } else if (setCount !== null || reps !== null || load !== null || duration !== null) {
    const one: ExerciseSet = reps !== null ? { reps, ...base } : { ...base };
    sets = Array.from({ length: setCount ?? 1 }, () => ({ ...one }));
  } else {
    sets = [];
  }

  return { exercise: { name: name.charAt(0).toUpperCase() + name.slice(1), sets }, ignored };
}

export function splitExercises(line: string): string[] {
  return line
    .replace(/(\d),(\d)/g, "$1.$2")
    .split(/[,;\n]+|\s\+\s/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseExercisesDetailed(line: string): ParsedExercise[] {
  return splitExercises(line)
    .map(parseExercise)
    .filter((p): p is ParsedExercise => p !== null);
}

export function parseExercises(line: string): Exercise[] {
  return parseExercisesDetailed(line).map((p) => p.exercise);
}

// Texte complet sur deux lignes (ou plus) : la première est le type, le reste les exercices.
export function parseWorkoutText(text: string): { type: string; exercises: Exercise[] } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const [type = "", ...rest] = lines;
  return { type, exercises: parseExercises(rest.join(", ")) };
}

// Affichage lisible : « 3 × 8 à 60 kg », « 2 × 8 à 60 kg, 1 × 6 à 65 kg », « 3 × 45 s ».
function formatNumber(n: number): string {
  return n.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
}

function formatDuration(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60} min`;
  if (seconds > 60) return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  return `${seconds} s`;
}

function sameSet(a: ExerciseSet, b: ExerciseSet) {
  return a.reps === b.reps && a.load_kg === b.load_kg && a.duration_s === b.duration_s;
}

export function formatSets(sets: ExerciseSet[] | undefined | null): string {
  if (!Array.isArray(sets) || sets.length === 0) return "";
  const groups: { set: ExerciseSet; count: number }[] = [];
  for (const set of sets) {
    const last = groups[groups.length - 1];
    if (last && sameSet(last.set, set)) last.count += 1;
    else groups.push({ set, count: 1 });
  }
  return groups
    .map(({ set, count }) => {
      const parts: string[] = [];
      const amount =
        typeof set.reps === "number"
          ? formatNumber(set.reps)
          : typeof set.duration_s === "number"
            ? formatDuration(set.duration_s)
            : null;
      if (amount) parts.push(`${count} × ${amount}`);
      else parts.push(count > 1 ? `${count} séries` : "1 série");
      if (typeof set.reps === "number" && typeof set.duration_s === "number") parts.push(formatDuration(set.duration_s));
      if (typeof set.load_kg === "number") parts.push(`à ${formatNumber(set.load_kg)} kg`);
      return parts.join(" ");
    })
    .join(", ");
}

export function formatExercise(exercise: Exercise): string {
  const sets = formatSets(exercise.sets);
  return sets ? `${exercise.name} — ${sets}` : exercise.name;
}

// Lecture défensive du jsonb écrit par l'agent.
export function asExercises(value: unknown): Exercise[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((e): e is Exercise => !!e && typeof e === "object" && typeof (e as Exercise).name === "string")
    .map((e) => ({ name: e.name, sets: Array.isArray(e.sets) ? e.sets.filter((s) => s && typeof s === "object") : [] }));
}
