import * as fs from "node:fs";
import * as path from "node:path";
import type { ToolDefinition } from "../llm.js";

// ===== DÉFINITION DE L'OUTIL (pour le LLM) =====

export const listFilesDefinition: ToolDefinition = {
  type: "function",
  function: {
    name: "listFiles",
    description:
      "Liste les fichiers et dossiers dans un répertoire du projet PHP. " +
      "Peut filtrer par extension (ex: php, twig, yaml). " +
      "Utilise ce tool pour explorer la structure du projet.",
    parameters: {
      type: "object",
      properties: {
        relativePath: {
          type: "string",
          description:
            "Chemin relatif depuis la racine du projet (ex: 'src', 'src/Controller'). Vide ou '.' pour la racine.",
        },
        extension: {
          type: "string",
          description:
            "Filtrer par extension de fichier (ex: 'php', 'twig', 'yaml'). Sans le point.",
        },
        recursive: {
          type: "boolean",
          description: "Si true, liste récursivement tous les sous-dossiers. Défaut: false.",
        },
        maxDepth: {
          type: "number",
          description: "Profondeur maximale de récursion (défaut: 5). Ignoré si recursive est false.",
        },
      },
    },
  },
};

// ===== VARIABLE GLOBALE : chemin du projet PHP =====

let projectRoot = "";

export function setProjectRoot(root: string): void {
  projectRoot = root;
}

// ===== FONCTION D'EXÉCUTION =====

export async function listFiles(args: Record<string, unknown>): Promise<string> {
  if (!projectRoot) {
    return JSON.stringify({ error: "Le chemin du projet PHP n'est pas configuré." });
  }

  const relativePath = (args.relativePath as string) || ".";
  const extension = args.extension as string | undefined;
  const recursive = (args.recursive as boolean) ?? false;
  const maxDepth = (args.maxDepth as number) ?? 5;

  const targetPath = path.resolve(projectRoot, relativePath);

  // Sécurité : vérifier qu'on reste dans le projet
  if (!targetPath.startsWith(path.resolve(projectRoot))) {
    return JSON.stringify({ error: "Accès refusé : chemin en dehors du projet." });
  }

  if (!fs.existsSync(targetPath)) {
    return JSON.stringify({ error: `Le chemin '${relativePath}' n'existe pas.` });
  }

  const stat = fs.statSync(targetPath);
  if (!stat.isDirectory()) {
    return JSON.stringify({ error: `'${relativePath}' n'est pas un dossier.` });
  }

  const results: { path: string; type: "file" | "directory"; size?: number }[] = [];

  function walk(dir: string, depth: number): void {
    if (depth > maxDepth) return;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      // Ignorer les dossiers typiquement non pertinents
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "vendor") {
        continue;
      }

      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(projectRoot, fullPath);

      if (entry.isDirectory()) {
        results.push({ path: rel, type: "directory" });
        if (recursive) {
          walk(fullPath, depth + 1);
        }
      } else if (entry.isFile()) {
        if (extension && !entry.name.endsWith(`.${extension}`)) {
          continue;
        }
        const fileStat = fs.statSync(fullPath);
        results.push({ path: rel, type: "file", size: fileStat.size });
      }
    }
  }

  walk(targetPath, 0);

  // Limiter la sortie pour ne pas surcharger le LLM
  const limited = results.slice(0, 200);

  return JSON.stringify({
    projectRoot,
    basePath: relativePath,
    totalEntries: results.length,
    truncated: results.length > 200,
    entries: limited,
  });
}
