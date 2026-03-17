import type { ToolDefinition } from "../llm.js";
import {
  setProjectRoot as setVectorStoreRoot,
  indexProject,
  search,
  getStats,
} from "../rag/vectorStore.js";
import { embedQuery, checkEmbedModel } from "../rag/embeddings.js";

// ===== DÉFINITION DE L'OUTIL (pour le LLM) =====

export const semanticSearchDefinition: ToolDefinition = {
  type: "function",
  function: {
    name: "semanticSearch",
    description:
      "Recherche sémantique dans le code PHP du projet. " +
      "Utilise des embeddings vectoriels pour trouver du code par sens/intention " +
      "plutôt que par texte exact. Idéal pour : trouver du code similaire, " +
      "comprendre comment un concept est implémenté, trouver des patterns. " +
      "Complémentaire à searchCode (grep exact).",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Question ou description en langage naturel de ce que tu cherches (ex: 'gestion de l'authentification', 'validation des formulaires').",
        },
        topK: {
          type: "number",
          description: "Nombre de résultats (défaut: 5, max: 20).",
        },
        reindex: {
          type: "boolean",
          description: "Forcer la ré-indexation de tous les fichiers avant la recherche (défaut: false).",
        },
      },
      required: ["query"],
    },
  },
};

// ===== VARIABLE GLOBALE =====

let projectRoot = "";
let isIndexed = false;

export function setProjectRoot(root: string): void {
  projectRoot = root;
  setVectorStoreRoot(root);
  isIndexed = false;
}

// ===== FONCTION D'EXÉCUTION =====

export async function semanticSearch(args: Record<string, unknown>): Promise<string> {
  if (!projectRoot) {
    return JSON.stringify({ error: "Le chemin du projet PHP n'est pas configuré." });
  }

  const query = args.query as string;
  if (!query) {
    return JSON.stringify({ error: "Le paramètre 'query' est requis." });
  }

  const topK = Math.min((args.topK as number) ?? 5, 20);
  const reindex = (args.reindex as boolean) ?? false;

  // Vérifier que le modèle d'embedding est disponible
  if (!isIndexed) {
    const modelOk = await checkEmbedModel();
    if (!modelOk) {
      return JSON.stringify({
        error: "Le modèle d'embedding n'est pas disponible. Lance : ollama pull nomic-embed-text",
      });
    }
  }

  // Indexer si nécessaire (incrémental par défaut)
  if (!isIndexed || reindex) {
    console.log("  📦 Indexation du projet...");
    const indexResult = await indexProject(reindex);
    isIndexed = true;
    console.log(
      `  ✅ Index : ${indexResult.totalFiles} fichiers, ${indexResult.totalChunks} chunks ` +
        `(${indexResult.newlyIndexed} nouveaux, ${indexResult.unchanged} inchangés, ${indexResult.removed} supprimés)`,
    );

    if (indexResult.errors.length > 0) {
      console.log(`  ⚠️  ${indexResult.errors.length} erreur(s) d'indexation`);
    }
  }

  // Embedding de la requête
  const queryEmbedding = await embedQuery(query);

  // Recherche par similarité
  const results = search(queryEmbedding, topK);

  // Formater la sortie (limiter le contenu pour ne pas surcharger le LLM)
  const formattedResults = results.map((r) => ({
    file: r.filePath,
    name: r.name,
    type: r.type,
    lines: `${r.startLine}-${r.endLine}`,
    score: Math.round(r.score * 1000) / 1000,
    content: r.content.length > 2000 ? r.content.slice(0, 2000) + "\n// ... (tronqué)" : r.content,
  }));

  const stats = getStats();

  return JSON.stringify({
    query,
    totalChunksSearched: stats.totalChunks,
    results: formattedResults,
  });
}
