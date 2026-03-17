import { chatCode } from "./phpLlm.js";
import type { Message, ToolDefinition } from "./llm.js";
import { listFilesDefinition, listFiles, setProjectRoot as setListFilesRoot } from "./tools/listFiles.js";
import { readFileDefinition, readFile, setProjectRoot as setReadFileRoot } from "./tools/readFile.js";
import { writeFileDefinition, writeFile, setProjectRoot as setWriteFileRoot } from "./tools/writeFile.js";
import { searchCodeDefinition, searchCode, setProjectRoot as setSearchCodeRoot } from "./tools/searchCode.js";
import {
  analyzeStructureDefinition,
  analyzeStructure,
  loadCachedContext,
  setProjectRoot as setAnalyzeRoot,
} from "./tools/analyzeStructure.js";
import {
  semanticSearchDefinition,
  semanticSearch,
  setProjectRoot as setSemanticSearchRoot,
} from "./tools/semanticSearch.js";

// ===== SYSTEM PROMPT =====

const BASE_PROMPT = `Tu es un expert en développement PHP. Tu analyses, corriges et améliores du code PHP.

TON RÔLE :
- Analyser la structure et le code d'un projet PHP
- Identifier les bugs, failles de sécurité, mauvaises pratiques
- Proposer des corrections concrètes avec le code corrigé
- Expliquer clairement chaque problème trouvé et pourquoi c'est un problème
- Respecter les conventions et patterns existants du projet

MÉTHODOLOGIE :
1. Si tu n'as pas encore analysé le projet, commence TOUJOURS par appeler analyzeStructure pour comprendre le projet
2. Utilise listFiles pour explorer les dossiers
3. Utilise readFile pour lire le code source
4. Utilise searchCode pour trouver des patterns, usages, définitions (recherche exacte / grep)
5. Utilise semanticSearch pour trouver du code par sens/intention (recherche sémantique par embeddings)
6. Utilise writeFile UNIQUEMENT quand l'utilisateur confirme vouloir appliquer une correction

RÈGLES :
- Ne modifie JAMAIS un fichier sans avoir d'abord lu son contenu complet avec readFile
- Propose toujours les corrections AVANT de les appliquer, attends la confirmation de l'utilisateur
- Quand tu proposes une correction, montre le code AVANT et APRÈS
- Respecte le style de code existant (indentation, conventions de nommage, etc.)
- Si le projet utilise un framework maison, adapte-toi à ses patterns au lieu d'imposer des patterns standard
- Réponds toujours en français

CATÉGORIES D'ANALYSE :
- **Sécurité** : injections SQL, XSS, CSRF, validation des entrées, gestion des mots de passe
- **Bugs** : erreurs logiques, types incorrects, null references, off-by-one
- **Performance** : requêtes N+1, boucles inutiles, cache manquant
- **Qualité** : code dupliqué, fonctions trop longues, couplage fort, nommage flou
- **PHP moderne** : utilisation de fonctionnalités PHP 8+ (types, enums, match, named arguments)

Quand tu trouves un problème, classe-le par sévérité : 🔴 Critique, 🟠 Important, 🟡 Mineur, 🔵 Suggestion.`;

let SYSTEM_PROMPT: Message = {
  role: "system",
  content: BASE_PROMPT,
};

/**
 * Configure le chemin du projet PHP et enrichit le system prompt avec le contexte en cache.
 */
export function initPhpAgent(projectPath: string): { hasCachedContext: boolean } {
  // Configurer tous les tools avec le chemin du projet
  setListFilesRoot(projectPath);
  setReadFileRoot(projectPath);
  setWriteFileRoot(projectPath);
  setSearchCodeRoot(projectPath);
  setAnalyzeRoot(projectPath);
  setSemanticSearchRoot(projectPath);

  // Charger le contexte en cache s'il existe
  const cached = loadCachedContext();

  if (cached) {
    const contextSummary = buildContextSummary(cached);
    SYSTEM_PROMPT = {
      role: "system",
      content: `${contextSummary}\n\n${BASE_PROMPT}`,
    };
    return { hasCachedContext: true };
  }

  SYSTEM_PROMPT = {
    role: "system",
    content: `Projet PHP situé dans : ${projectPath}\n\nTu n'as pas encore analysé ce projet. Commence par appeler analyzeStructure.\n\n${BASE_PROMPT}`,
  };
  return { hasCachedContext: false };
}

function buildContextSummary(context: any): string {
  const lines: string[] = [];
  lines.push(`Projet PHP : ${context.projectRoot}`);
  lines.push(`Analysé le : ${context.analyzedAt}`);
  lines.push(`Framework : ${context.framework.detected} (${context.framework.clues.join(", ")})`);
  lines.push(`Fichiers PHP : ${context.structure.phpFileCount}, Twig : ${context.structure.twigFileCount}`);

  if (context.patterns.hasComposer) {
    lines.push(`Dépendances principales : ${context.patterns.composerDeps.slice(0, 15).join(", ")}`);
  }
  if (context.patterns.hasORM) {
    lines.push(`ORM : ${context.patterns.ormType}`);
  }
  if (context.patterns.hasTemplating) {
    lines.push(`Templating : ${context.patterns.templateEngine}`);
  }
  if (Object.keys(context.conventions.psr4Mappings).length > 0) {
    const mappings = Object.entries(context.conventions.psr4Mappings)
      .map(([ns, dir]) => `${ns} → ${dir}`)
      .join(", ");
    lines.push(`PSR-4 : ${mappings}`);
  }

  lines.push(`Dossiers racine : ${context.structure.topLevelDirs.join(", ")}`);

  if (context.conventions.keyDirectories) {
    const dirs = Object.keys(context.conventions.keyDirectories);
    lines.push(`Dossiers avec du PHP : ${dirs.join(", ")}`);
  }

  return `CONTEXTE DU PROJET (en cache) :\n${lines.join("\n")}`;
}

// ===== REGISTRE D'OUTILS =====

const toolDefinitions: ToolDefinition[] = [
  analyzeStructureDefinition,
  listFilesDefinition,
  readFileDefinition,
  writeFileDefinition,
  searchCodeDefinition,
  semanticSearchDefinition,
];

const toolRegistry: Record<string, (args: Record<string, unknown>) => Promise<string>> = {
  analyzeStructure,
  listFiles,
  readFile,
  writeFile,
  searchCode,
  semanticSearch,
};

// ===== BOUCLE REACT =====

const MAX_ITERATIONS = 15; // Plus d'itérations car l'analyse de code nécessite plus d'allers-retours

export async function runPhpAgent(
  userMessage: string,
  history: Message[] = [],
): Promise<{ response: string; history: Message[] }> {
  history.push({ role: "user", content: userMessage });

  const messages: Message[] = [SYSTEM_PROMPT, ...history];

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const response = await chatCode(messages, toolDefinitions);

    messages.push(response);
    history.push(response);

    if (response.tool_calls && response.tool_calls.length > 0) {
      for (const toolCall of response.tool_calls) {
        const toolFn = toolRegistry[toolCall.function.name];

        if (!toolFn) {
          const errorMsg: Message = {
            role: "tool",
            content: JSON.stringify({ error: `Outil inconnu : ${toolCall.function.name}` }),
            tool_call_id: toolCall.id,
          };
          messages.push(errorMsg);
          history.push(errorMsg);
          continue;
        }

        console.log(`  🔧 ${toolCall.function.name}(${JSON.stringify(toolCall.function.arguments).slice(0, 80)}...)`);

        const result = await toolFn(toolCall.function.arguments);

        const toolMsg: Message = {
          role: "tool",
          content: result,
          tool_call_id: toolCall.id,
        };
        messages.push(toolMsg);
        history.push(toolMsg);
      }
      continue;
    }

    return { response: response.content, history };
  }

  return { response: "Désolé, j'ai atteint le nombre maximum d'itérations.", history };
}
