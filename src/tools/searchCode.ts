import * as fs from "node:fs";
import * as path from "node:path";
import type { ToolDefinition } from "../llm.js";

// ===== DÉFINITION DE L'OUTIL (pour le LLM) =====

export const searchCodeDefinition: ToolDefinition = {
  type: "function",
  function: {
    name: "searchCode",
    description:
      "Recherche un texte ou un pattern dans les fichiers du projet PHP. " +
      "Comme un grep récursif. Retourne les fichiers et lignes correspondantes. " +
      "Utile pour trouver des usages, des classes, des fonctions, des patterns.",
    parameters: {
      type: "object",
      properties: {
        pattern: {
          type: "string",
          description: "Texte ou expression régulière à chercher.",
        },
        extension: {
          type: "string",
          description: "Filtrer par extension (ex: 'php', 'twig'). Sans le point.",
        },
        relativePath: {
          type: "string",
          description: "Chercher uniquement dans ce sous-dossier (ex: 'src/Controller').",
        },
        caseSensitive: {
          type: "boolean",
          description: "Recherche sensible à la casse (défaut: false).",
        },
        maxResults: {
          type: "number",
          description: "Nombre maximum de résultats (défaut: 50).",
        },
      },
      required: ["pattern"],
    },
  },
};

// ===== VARIABLE GLOBALE =====

let projectRoot = "";

export function setProjectRoot(root: string): void {
  projectRoot = root;
}

// ===== FONCTION D'EXÉCUTION =====

interface SearchMatch {
  file: string;
  line: number;
  content: string;
}

export async function searchCode(args: Record<string, unknown>): Promise<string> {
  if (!projectRoot) {
    return JSON.stringify({ error: "Le chemin du projet PHP n'est pas configuré." });
  }

  const pattern = args.pattern as string;
  if (!pattern) {
    return JSON.stringify({ error: "Le paramètre 'pattern' est requis." });
  }

  const extension = args.extension as string | undefined;
  const relativePath = (args.relativePath as string) || ".";
  const caseSensitive = (args.caseSensitive as boolean) ?? false;
  const maxResults = (args.maxResults as number) ?? 50;

  const searchRoot = path.resolve(projectRoot, relativePath);

  if (!searchRoot.startsWith(path.resolve(projectRoot))) {
    return JSON.stringify({ error: "Accès refusé : chemin en dehors du projet." });
  }

  if (!fs.existsSync(searchRoot)) {
    return JSON.stringify({ error: `Le chemin '${relativePath}' n'existe pas.` });
  }

  let regex: RegExp;
  try {
    regex = new RegExp(pattern, caseSensitive ? "g" : "gi");
  } catch {
    // Si le pattern n'est pas une regex valide, chercher en littéral
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    regex = new RegExp(escaped, caseSensitive ? "g" : "gi");
  }

  const matches: SearchMatch[] = [];
  const SKIP_DIRS = new Set([".git", "node_modules", "vendor", ".idea", "cache", "var", "logs"]);

  function walk(dir: string): void {
    if (matches.length >= maxResults) return;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (matches.length >= maxResults) return;

      if (entry.name.startsWith(".") && entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name)) continue;

      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        if (extension && !entry.name.endsWith(`.${extension}`)) continue;

        // Ignorer les fichiers binaires / trop gros
        const stat = fs.statSync(fullPath);
        if (stat.size > 500_000) continue;

        let content: string;
        try {
          content = fs.readFileSync(fullPath, "utf-8");
        } catch {
          continue;
        }

        const lines = content.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (matches.length >= maxResults) break;
          const line = lines[i]!;
          regex.lastIndex = 0;
          if (regex.test(line)) {
            matches.push({
              file: path.relative(projectRoot, fullPath),
              line: i + 1,
              content: line.trim().slice(0, 200),
            });
          }
        }
      }
    }
  }

  walk(searchRoot);

  return JSON.stringify({
    pattern,
    searchPath: relativePath,
    totalMatches: matches.length,
    truncated: matches.length >= maxResults,
    matches,
  });
}
