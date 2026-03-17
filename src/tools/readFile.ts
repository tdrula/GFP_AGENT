import * as fs from "node:fs";
import * as path from "node:path";
import type { ToolDefinition } from "../llm.js";

// ===== DÉFINITION DE L'OUTIL (pour le LLM) =====

export const readFileDefinition: ToolDefinition = {
  type: "function",
  function: {
    name: "readFile",
    description:
      "Lit le contenu d'un fichier du projet PHP. " +
      "Retourne le contenu avec les numéros de ligne. " +
      "Peut lire une portion du fichier si besoin (startLine/endLine).",
    parameters: {
      type: "object",
      properties: {
        relativePath: {
          type: "string",
          description: "Chemin relatif du fichier depuis la racine du projet (ex: 'src/Controller/HomeController.php').",
        },
        startLine: {
          type: "number",
          description: "Ligne de début (1-based). Optionnel.",
        },
        endLine: {
          type: "number",
          description: "Ligne de fin (1-based, inclusive). Optionnel.",
        },
      },
      required: ["relativePath"],
    },
  },
};

// ===== VARIABLE GLOBALE =====

let projectRoot = "";

export function setProjectRoot(root: string): void {
  projectRoot = root;
}

// ===== FONCTION D'EXÉCUTION =====

export async function readFile(args: Record<string, unknown>): Promise<string> {
  if (!projectRoot) {
    return JSON.stringify({ error: "Le chemin du projet PHP n'est pas configuré." });
  }

  const relativePath = args.relativePath as string;
  if (!relativePath) {
    return JSON.stringify({ error: "Le paramètre 'relativePath' est requis." });
  }

  const fullPath = path.resolve(projectRoot, relativePath);

  // Sécurité : vérifier qu'on reste dans le projet
  if (!fullPath.startsWith(path.resolve(projectRoot))) {
    return JSON.stringify({ error: "Accès refusé : chemin en dehors du projet." });
  }

  if (!fs.existsSync(fullPath)) {
    return JSON.stringify({ error: `Le fichier '${relativePath}' n'existe pas.` });
  }

  const stat = fs.statSync(fullPath);
  if (!stat.isFile()) {
    return JSON.stringify({ error: `'${relativePath}' n'est pas un fichier.` });
  }

  // Vérifier la taille (limiter à 100KB)
  if (stat.size > 100_000) {
    return JSON.stringify({
      error: `Fichier trop volumineux (${Math.round(stat.size / 1024)}KB). Utilise startLine/endLine pour lire par portions.`,
      totalSize: stat.size,
    });
  }

  const content = fs.readFileSync(fullPath, "utf-8");
  const lines = content.split("\n");

  const startLine = (args.startLine as number) ?? 1;
  const endLine = (args.endLine as number) ?? lines.length;

  const start = Math.max(1, startLine) - 1;
  const end = Math.min(lines.length, endLine);

  const numberedLines = lines
    .slice(start, end)
    .map((line, i) => `${start + i + 1}: ${line}`)
    .join("\n");

  return JSON.stringify({
    file: relativePath,
    totalLines: lines.length,
    showing: { from: start + 1, to: end },
    content: numberedLines,
  });
}
