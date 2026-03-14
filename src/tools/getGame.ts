import api from "../api.js";
import type { ToolDefinition } from "../llm.js";

// ===== DÉFINITION DE L'OUTIL (pour le LLM) =====

export const getGameDefinition: ToolDefinition = {
  type: "function",
  function: {
    name: "getGame",
    description: "Récupère le détail complet d'un jeu vidéo par son ID. L'ID doit provenir des résultats de searchGames. Ne jamais inventer un ID.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "number", description: "L'identifiant unique du jeu" }
      },
      required: ["id"]
    }
  }
};

// (API_BASE et auth sont gérés par api.ts)

// ===== FONCTION D'EXÉCUTION =====

/**
 * Appelée quand le LLM demande à utiliser getGame.
 * Reçoit les arguments (avec id), retourne un string JSON.
 *
 * TODO :
 * 1. Extraire l'id depuis args
 * 2. Faire un GET vers API_BASE/api/games/{id}
 * 3. Extraire les champs utiles (title, summary, pegiRating, metacriticScore,
 *    releaseDate, status, platforms, genres, coverUrl...)
 * 4. Retourner le résultat en JSON.stringify()
 */
export async function getGame(args: Record<string, unknown>): Promise<string> {
  const id = args.id;

  let game;
  try {
    const response = await api.get(`/games/${id}`);
    game = response.data;
  } catch (error: any) {
    return JSON.stringify({ error: `Jeu id=${id} introuvable (${error.response?.status ?? "erreur réseau"}). Utilise d'abord searchGames pour trouver le bon ID.` });
  }

  // --- Ton garde-fou (amélioré) ---
  // Bonne idée de vérifier, mais retourne un objet d'erreur plutôt qu'un string "non"
  // Le LLM comprendra mieux un message structuré
  if (!game) return JSON.stringify({ error: "Jeu non trouvé" });

  // --- Ce que j'ajoute : résumer les champs utiles ---
  // Sans ça, tu envoies TOUT l'objet au LLM (igdbId, steamAppId, createdAt, updatedAt...)
  // Le LLM n'a pas besoin de tout ça, ça le ralentit et le rend moins précis
  // On garde uniquement ce qui est utile pour répondre au parent
  const summary: Record<string, unknown> = {
    id: game.id,
    title: game.title,
    firstReleaseDate: game.firstReleaseDate,
    platforms: Array.isArray(game.gamePlatforms)
      ? game.gamePlatforms.map((gp: any) => gp.platform?.name).filter(Boolean)
      : [],
  };
  if (game.metacriticScore != null) summary.metacriticScore = game.metacriticScore;

  return JSON.stringify(summary);
}
