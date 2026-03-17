import * as fs from "node:fs";
import * as path from "node:path";
import type { ToolDefinition } from "../llm.js";

// ===== DÉFINITION DE L'OUTIL (pour le LLM) =====

export const writeFileDefinition: ToolDefinition = {
  type: "function",
  function: {
    name: "writeFile",
    description:
      "Écrit ou modifie un fichier du projet PHP. " +
      "Peut remplacer tout le contenu ou seulement certaines lignes. " +
      "IMPORTANT : toujours lire le fichier avec readFile AVANT de le modifier, pour connaître le contenu actuel.",
    parameters: {
      type: "object",
      properties: {
        relativePath: {
          type: "string",
          description: "Chemin relatif du fichier depuis la racine du projet.",
        },
        content: {
          type: "string",
          description: "Le nouveau contenu complet du fichier.",
        },
        replacements: {
          type: "array",
          description:
            "Alternative à 'content' : liste de remplacements ciblés. Chaque élément a 'oldText' et 'newText'.",
          items: {
            type: "object",
            properties: {
              oldText: { type: "string", description: "Texte exact à remplacer (tel quel dans le fichier)." },
              newText: { type: "string", description: "Texte de remplacement." },
            },
            required: ["oldText", "newText"],
          },
        },
        createBackup: {
          type: "boolean",
          description: "Créer une copie .bak avant modification (défaut: true).",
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

export async function writeFile(args: Record<string, unknown>): Promise<string> {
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

  const createBackup = (args.createBackup as boolean) ?? true;
  const content = args.content as string | undefined;
  const replacements = args.replacements as Array<{ oldText: string; newText: string }> | undefined;

  if (!content && !replacements) {
    return JSON.stringify({ error: "Il faut fournir 'content' ou 'replacements'." });
  }

  // Mode remplacement ciblé
  if (replacements && replacements.length > 0) {
    if (!fs.existsSync(fullPath)) {
      return JSON.stringify({ error: `Le fichier '${relativePath}' n'existe pas.` });
    }

    let fileContent = fs.readFileSync(fullPath, "utf-8");

    // Backup
    if (createBackup) {
      fs.writeFileSync(`${fullPath}.bak`, fileContent, "utf-8");
    }

    const applied: string[] = [];
    const failed: string[] = [];

    for (const rep of replacements) {
      if (fileContent.includes(rep.oldText)) {
        fileContent = fileContent.replace(rep.oldText, rep.newText);
        applied.push(rep.oldText.slice(0, 60));
      } else {
        failed.push(rep.oldText.slice(0, 60));
      }
    }

    fs.writeFileSync(fullPath, fileContent, "utf-8");

    return JSON.stringify({
      file: relativePath,
      mode: "replacements",
      applied: applied.length,
      failed: failed.length,
      failedTexts: failed,
      backupCreated: createBackup,
    });
  }

  // Mode remplacement complet
  if (content !== undefined) {
    if (fs.existsSync(fullPath) && createBackup) {
      const existing = fs.readFileSync(fullPath, "utf-8");
      fs.writeFileSync(`${fullPath}.bak`, existing, "utf-8");
    }

    // Créer les dossiers parents si nécessaire
    const dir = path.dirname(fullPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(fullPath, content, "utf-8");

    return JSON.stringify({
      file: relativePath,
      mode: "full_write",
      linesWritten: content.split("\n").length,
      backupCreated: createBackup && fs.existsSync(`${fullPath}.bak`),
    });
  }

  return JSON.stringify({ error: "Rien à écrire." });
}
