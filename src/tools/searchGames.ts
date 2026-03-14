import api from "../api.js";
import type { ToolDefinition } from "../llm.js";

// ===== DÉFINITION DE L'OUTIL (pour le LLM) =====

export const searchGamesDefinition: ToolDefinition = {
  type: "function",
  function: {
    name: "searchGames",
    description: "Recherche des jeux vidéo. Peut filtrer par plateforme, genre, PEGI, Metacritic, statut et titre.",
    parameters: {
      type: "object",
      properties: {
        title:         { type: "string", description: "Recherche par titre (partiel)" },
        platformSlug:  { type: "string", description: "Slug plateforme (ex: ps5, switch, switch-2, ps4--1, series-x-s)" },
        genreSlug:     { type: "string", description: "Slug genre (ex: adventure, role-playing-rpg, shooter, sport, puzzle, racing, strategy)" },
        pegiRating:    { type: "number", description: "Rating PEGI : 3, 7, 12, 16 ou 18" },
        metacriticMin: { type: "number", description: "Score Metacritic minimum (0-100)" },
        status:        { type: "string", description: "Statut : released, upcoming, early_access, rumored" },
        dateAfter:     { type: "string", description: "Date de sortie après (format: YYYY-MM-DD). Ex: 2026-03-01" },
        dateBefore:    { type: "string", description: "Date de sortie avant (format: YYYY-MM-DD). Ex: 2026-03-31" },
      }
    }
  }
};

// (API_BASE et auth sont gérés par api.ts)

// ===== FONCTION D'EXÉCUTION (pour ton code) =====

/**
 * Appelée quand le LLM demande à utiliser searchGames.
 * Reçoit les arguments choisis par le LLM, retourne un string JSON.
 *
 * TODO :
 * 1. Transformer les arguments en query params pour l'API Symfony :
 *    - platformSlug  → ?gamePlatforms.platform.slug=xxx
 *    - genreSlug     → ?genres.slug=xxx
 *    - pegiRating    → ?pegiRating=xxx
 *    - metacriticMin → ?metacriticScore[gte]=xxx
 *    - title         → ?title=xxx
 *    - status        → ?status=xxx
 * 2. Faire un GET vers API_BASE/api/games avec ces params
 * 3. Extraire les jeux : response.data["hydra:member"]
 * 4. Limiter à 10 jeux et résumer chaque jeu (id, title, pegiRating, metacriticScore, platforms, genres)
 * 5. Retourner le résultat en JSON.stringify()
 */
export async function searchGames(args: Record<string, unknown>): Promise<string> {

  // --- Étape 1 : Transformer les arguments du LLM en query params pour l'API Symfony ---
  // Le LLM envoie { platformSlug: "ps5" }
  // Mais l'API Symfony attend ?gamePlatforms.platform.slug=ps5
  // Ce mapping fait la traduction entre les deux


  const params: Record<string, unknown> = {};

  if (args.platformSlug)  params["gamePlatforms.platform.slug"] = args.platformSlug;
  if (args.genreSlug)     params["genres.slug"] = args.genreSlug;
  if (args.pegiRating)    params["pegiRating"] = args.pegiRating;
  if (args.metacriticMin) params["metacriticScore[gte]"] = args.metacriticMin;
  if (args.title)         params["title"] = args.title;
  if (args.status)        params["status"] = args.status;
  if (args.dateAfter)     params["firstReleaseDate[after]"] = args.dateAfter;
  if (args.dateBefore)    params["firstReleaseDate[before]"] = args.dateBefore;

  params["itemsPerPage"] = 25;

  // --- Étape 2 : Appeler l'API Symfony ---
  // axios.get transforme automatiquement l'objet params en query string
  // Ex: { pegiRating: 7 } → ?pegiRating=7

  let data;
  try {
    const response = await api.get("/games", { params });
    data = response.data;
  } catch (error: any) {
    return JSON.stringify({ error: `Erreur API (${error.response?.status ?? "réseau"})`, params });
  }

  // --- Étape 3 : Extraire les jeux de la réponse ---
  // API Platform (Symfony) retourne les données au format JSON-LD / Hydra
  // Les résultats sont dans le champ "hydra:member" (c'est un tableau de jeux)

  const games = Array.isArray(data) ? data : (data["hydra:member"] ?? []);

  // L'API retourne par défaut en DESC (plus récent d'abord)
  // On inverse pour avoir ASC (plus ancien d'abord = mars avant avril etc.)
  games.reverse();

  // --- Étape 4 : Résumer les jeux (on ne garde que les champs utiles) ---
  // On limite à 10 pour ne pas envoyer trop de données au LLM
  // Plus le contexte est gros, plus le LLM est lent et imprécis

  // searchGames retourne tout ce qu'on a, pour ne pas dépendre du chaînage tool calls
  const summary = games.slice(0, 25).map((game: any) => {
    const entry: Record<string, unknown> = {
      id: game.id,
      title: game.title,
      firstReleaseDate: game.firstReleaseDate,
      genres: Array.isArray(game.genres)
        ? game.genres.map((g: any) => g.name).filter(Boolean)
        : [],
      platforms: Array.isArray(game.gamePlatforms)
        ? game.gamePlatforms.map((gp: any) => gp.platform?.name).filter(Boolean)
        : [],
    };
    const pegi = game.pegiRating ?? game.pegiFromSteam;
    if (pegi != null) entry.pegiRating = pegi;
    if (game.metacriticScore != null) entry.metacriticScore = game.metacriticScore;
    return entry;
  });

  // Si un seul jeu trouvé, récupérer automatiquement sa description
  if (summary.length === 1) {
    try {
      const detail = await api.get(`/games/${summary[0].id}`);
      const game = detail.data;
      if (game.summary) summary[0].summary = game.summary;
    } catch { /* on garde juste le résumé basique */ }
  }

  return JSON.stringify({
    games: summary,
  });
}
