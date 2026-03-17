import * as fs from "node:fs";
import * as path from "node:path";
import type { ToolDefinition } from "../llm.js";

// ===== DÉFINITION DE L'OUTIL (pour le LLM) =====

export const analyzeStructureDefinition: ToolDefinition = {
  type: "function",
  function: {
    name: "analyzeStructure",
    description:
      "Analyse la structure complète du projet PHP : arborescence, fichiers de config, " +
      "patterns détectés (MVC, routing, ORM, etc.), conventions de nommage. " +
      "Appelle ce tool UNE SEULE FOIS au début pour comprendre le projet. " +
      "Le résultat est automatiquement mis en cache.",
    parameters: {
      type: "object",
      properties: {
        forceRefresh: {
          type: "boolean",
          description: "Forcer une nouvelle analyse même si un cache existe (défaut: false).",
        },
      },
    },
  },
};

// ===== VARIABLE GLOBALE =====

let projectRoot = "";

export function setProjectRoot(root: string): void {
  projectRoot = root;
}

// ===== TYPES =====

interface ProjectContext {
  analyzedAt: string;
  projectRoot: string;
  structure: {
    topLevelDirs: string[];
    topLevelFiles: string[];
    phpFileCount: number;
    twigFileCount: number;
    configFiles: string[];
  };
  framework: {
    detected: string;
    clues: string[];
  };
  patterns: {
    hasComposer: boolean;
    composerDeps: string[];
    hasRouting: boolean;
    routingFiles: string[];
    hasORM: boolean;
    ormType: string;
    hasTemplating: boolean;
    templateEngine: string;
    hasMigrations: boolean;
    hasTests: boolean;
    testFramework: string;
  };
  conventions: {
    namespaceRoot: string;
    psr4Mappings: Record<string, string>;
    keyDirectories: Record<string, string[]>;
  };
  sampleFiles: { path: string; purpose: string }[];
}

const CONTEXT_FILE = ".php-agent-context.json";

// ===== FONCTIONS UTILITAIRES =====

function findFiles(dir: string, ext: string, maxDepth: number, depth = 0): string[] {
  if (depth > maxDepth) return [];
  const results: string[] = [];
  const SKIP = new Set([".git", "node_modules", "vendor", ".idea", "cache", "var", "logs", "public/build"]);

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (entry.name.startsWith(".") && entry.isDirectory()) continue;
    if (SKIP.has(entry.name)) continue;

    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findFiles(full, ext, maxDepth, depth + 1));
    } else if (entry.isFile() && entry.name.endsWith(`.${ext}`)) {
      results.push(path.relative(projectRoot, full));
    }
  }
  return results;
}

function readJsonSafe(filePath: string): Record<string, unknown> | null {
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(content) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function fileContains(filePath: string, pattern: string): boolean {
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    return content.includes(pattern);
  } catch {
    return false;
  }
}

// ===== FONCTION D'EXÉCUTION =====

export async function analyzeStructure(args: Record<string, unknown>): Promise<string> {
  if (!projectRoot) {
    return JSON.stringify({ error: "Le chemin du projet PHP n'est pas configuré." });
  }

  const forceRefresh = (args.forceRefresh as boolean) ?? false;
  const contextPath = path.join(projectRoot, CONTEXT_FILE);

  // Vérifier le cache
  if (!forceRefresh && fs.existsSync(contextPath)) {
    try {
      const cached = fs.readFileSync(contextPath, "utf-8");
      const context = JSON.parse(cached) as ProjectContext;
      return JSON.stringify({ source: "cache", context });
    } catch {
      // Cache corrompu, on refait l'analyse
    }
  }

  // === ANALYSE ===

  const context: ProjectContext = {
    analyzedAt: new Date().toISOString(),
    projectRoot,
    structure: {
      topLevelDirs: [],
      topLevelFiles: [],
      phpFileCount: 0,
      twigFileCount: 0,
      configFiles: [],
    },
    framework: {
      detected: "custom",
      clues: [],
    },
    patterns: {
      hasComposer: false,
      composerDeps: [],
      hasRouting: false,
      routingFiles: [],
      hasORM: false,
      ormType: "",
      hasTemplating: false,
      templateEngine: "",
      hasMigrations: false,
      hasTests: false,
      testFramework: "",
    },
    conventions: {
      namespaceRoot: "",
      psr4Mappings: {},
      keyDirectories: {},
    },
    sampleFiles: [],
  };

  // 1. Structure top-level
  const topEntries = fs.readdirSync(projectRoot, { withFileTypes: true });
  for (const entry of topEntries) {
    if (entry.name.startsWith(".") && entry.name !== ".env") continue;
    if (entry.isDirectory()) {
      context.structure.topLevelDirs.push(entry.name);
    } else {
      context.structure.topLevelFiles.push(entry.name);
    }
  }

  // 2. Compter les fichiers PHP et Twig
  const phpFiles = findFiles(projectRoot, "php", 8);
  const twigFiles = findFiles(projectRoot, "twig", 8);
  context.structure.phpFileCount = phpFiles.length;
  context.structure.twigFileCount = twigFiles.length;

  // 3. Fichiers de config
  const configExts = ["yaml", "yml", "json", "xml", "ini", "env", "neon"];
  for (const ext of configExts) {
    const files = findFiles(projectRoot, ext, 3);
    context.structure.configFiles.push(...files);
  }
  // Ajouter les fichiers de config sans extension commune
  for (const name of [".env", ".env.local", "Makefile", "docker-compose.yml", "docker-compose.yaml"]) {
    if (fs.existsSync(path.join(projectRoot, name))) {
      if (!context.structure.configFiles.includes(name)) {
        context.structure.configFiles.push(name);
      }
    }
  }

  // 4. Détecter le framework
  const composerPath = path.join(projectRoot, "composer.json");
  if (fs.existsSync(composerPath)) {
    context.patterns.hasComposer = true;
    const composer = readJsonSafe(composerPath);

    if (composer) {
      const require = (composer.require ?? {}) as Record<string, string>;
      const requireDev = (composer["require-dev"] ?? {}) as Record<string, string>;
      const allDeps = { ...require, ...requireDev };
      context.patterns.composerDeps = Object.keys(allDeps);

      // Détection framework
      if (allDeps["symfony/framework-bundle"]) {
        context.framework.detected = "symfony";
        context.framework.clues.push("symfony/framework-bundle dans composer.json");
      } else if (allDeps["laravel/framework"]) {
        context.framework.detected = "laravel";
        context.framework.clues.push("laravel/framework dans composer.json");
      } else if (allDeps["slim/slim"]) {
        context.framework.detected = "slim";
        context.framework.clues.push("slim/slim dans composer.json");
      } else {
        // Framework maison - chercher des indices
        context.framework.detected = "custom";
        context.framework.clues.push("Aucun framework majeur détecté dans composer.json");
      }

      // ORM
      if (allDeps["doctrine/orm"] || allDeps["doctrine/dbal"]) {
        context.patterns.hasORM = true;
        context.patterns.ormType = "doctrine";
      } else if (allDeps["illuminate/database"]) {
        context.patterns.hasORM = true;
        context.patterns.ormType = "eloquent";
      }

      // Templating
      if (allDeps["twig/twig"] || allDeps["symfony/twig-bundle"]) {
        context.patterns.hasTemplating = true;
        context.patterns.templateEngine = "twig";
      } else if (allDeps["blade-ui-kit/blade-icons"]) {
        context.patterns.hasTemplating = true;
        context.patterns.templateEngine = "blade";
      }

      // Tests
      if (allDeps["phpunit/phpunit"]) {
        context.patterns.hasTests = true;
        context.patterns.testFramework = "phpunit";
      } else if (allDeps["pestphp/pest"]) {
        context.patterns.hasTests = true;
        context.patterns.testFramework = "pest";
      }

      // PSR-4 autoload
      const autoload = composer.autoload as Record<string, unknown> | undefined;
      if (autoload?.["psr-4"]) {
        context.conventions.psr4Mappings = autoload["psr-4"] as Record<string, string>;
        const namespaces = Object.keys(context.conventions.psr4Mappings);
        if (namespaces.length > 0) {
          context.conventions.namespaceRoot = namespaces[0]!;
        }
      }
    }
  } else {
    // Pas de composer.json — framework 100% maison
    context.framework.detected = "custom";
    context.framework.clues.push("Pas de composer.json — framework maison");

    // Chercher un autoloader ou index.php
    if (fs.existsSync(path.join(projectRoot, "index.php"))) {
      context.framework.clues.push("index.php à la racine (probable point d'entrée)");
    }
    const publicIndex = path.join(projectRoot, "public", "index.php");
    if (fs.existsSync(publicIndex)) {
      context.framework.clues.push("public/index.php (probable front controller)");
    }
  }

  // 5. Routing
  const routingPatterns = ["Route::", "->get(", "->post(", "Router", "route", "routing"];
  for (const phpFile of phpFiles.slice(0, 100)) {
    const fullPath = path.join(projectRoot, phpFile);
    for (const pat of routingPatterns) {
      if (fileContains(fullPath, pat)) {
        context.patterns.hasRouting = true;
        if (!context.patterns.routingFiles.includes(phpFile) && context.patterns.routingFiles.length < 10) {
          context.patterns.routingFiles.push(phpFile);
        }
        break;
      }
    }
  }

  // 6. Migrations
  for (const phpFile of phpFiles) {
    if (phpFile.toLowerCase().includes("migration")) {
      context.patterns.hasMigrations = true;
      break;
    }
  }

  // 7. Répertoires clés
  const keyDirs: Record<string, string[]> = {};
  for (const phpFile of phpFiles) {
    const dir = path.dirname(phpFile);
    const parts = dir.split(path.sep);
    const topDir = parts[0] ?? ".";
    if (!keyDirs[topDir]) keyDirs[topDir] = [];
    if (keyDirs[topDir]!.length < 5) {
      keyDirs[topDir]!.push(phpFile);
    }
  }
  context.conventions.keyDirectories = keyDirs;

  // 8. Fichiers d'exemple (premiers fichiers dans chaque sous-dossier important)
  const importantDirs = ["src", "app", "lib", "core", "controllers", "models", "views", "config"];
  for (const dir of importantDirs) {
    const dirPath = path.join(projectRoot, dir);
    if (fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory()) {
      const files = findFiles(dirPath, "php", 2);
      for (const f of files.slice(0, 3)) {
        context.sampleFiles.push({ path: f, purpose: `Fichier dans ${dir}/` });
      }
    }
  }

  // Sauvegarder le contexte en cache
  fs.writeFileSync(contextPath, JSON.stringify(context, null, 2), "utf-8");

  return JSON.stringify({ source: "fresh_analysis", context });
}

// ===== CHARGEMENT DU CACHE =====

export function loadCachedContext(): ProjectContext | null {
  if (!projectRoot) return null;
  const contextPath = path.join(projectRoot, CONTEXT_FILE);
  if (!fs.existsSync(contextPath)) return null;
  try {
    const content = fs.readFileSync(contextPath, "utf-8");
    return JSON.parse(content) as ProjectContext;
  } catch {
    return null;
  }
}
