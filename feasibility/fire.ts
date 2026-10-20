// Test 1(b) : déclencher une routine depuis le serveur et récupérer le lien de session.
// Usage : pnpm fire <slug> "<texte>"
import { fireRoutine } from "@hapaxio/shared/routines";

const [slug = "test", ...words] = process.argv.slice(2);
const text = words.join(" ") || "Test 1(b) : insère une ligne check='1b' dans feasibility_checks.";

const res = await fireRoutine(slug, text);
console.log(JSON.stringify(res, null, 2));
if (!res.ok) process.exitCode = 1;
