import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": fromHere("./src"),
      // `server-only` lève une erreur hors des composants serveur : dans les tests, on le remplace
      // par le module vide que le paquet fournit lui-même pour la condition « react-server ».
      "server-only": fromHere("./node_modules/server-only/empty.js"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
