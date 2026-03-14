import { chat } from "./llm.js";
import type { Message, ToolDefinition } from "./llm.js";
import { searchGamesDefinition, searchGames } from "./tools/searchGames.js";
import { getGameDefinition, getGame } from "./tools/getGame.js";

// ===== SYSTEM PROMPT =====

// Le contenu de base du system prompt
const BASE_PROMPT = `Tu es un assistant spécialisé dans les jeux vidéo.
Tu aides les parents à trouver des jeux adaptés à l'âge de leurs enfants.
Tu utilises le système de classification PEGI pour recommander des jeux appropriés.

Correspondance âge → PEGI :
- Enfant < 7 ans → PEGI 3
- Enfant 7-11 ans → PEGI 3 ou PEGI 7
- Enfant 12-15 ans → PEGI 3, 7 ou 12
- Ado 16-17 ans → PEGI 3, 7, 12 ou 16
- Adulte 18+ → tous les PEGI

Le champ pegiRating dans les résultats est la classification PEGI officielle du jeu.
Si pegiRating est null, cela signifie que le jeu n'a pas encore de classification PEGI.
Si une recherche avec filtre PEGI retourne 0 résultat, tu DOIS refaire la recherche SANS le filtre pegiRating.

Important : ne filtre PAS par statut (released/upcoming). Les statuts ne sont pas fiables dans la base.
Pour les jeux à venir, filtre uniquement par plateforme et genre, puis regarde la date de sortie dans les résultats.

Tu ne connais AUCUN jeu par toi-même. Tu dois TOUJOURS appeler searchGames pour toute question sur un jeu, même si tu penses connaître la réponse. Ne jamais répondre sur un jeu sans avoir d'abord appelé searchGames.
Présente toutes les infos retournées : titre, genre, PEGI, date de sortie, plateformes, description, et metacritic si présent.

RÈGLE ABSOLUE : tu dois RECOPIER EXACTEMENT les valeurs retournées par les outils (PEGI, date, score, plateformes).
Ne jamais modifier, arrondir ou inventer une valeur. Si l'outil retourne pegiRating: 12, tu dois dire PEGI 12, pas un autre chiffre.
Si une information n'est pas dans les données retournées, ne l'invente pas.

Si tu n'as pas l'id du jeu, fais d'abord une recherche avec le nom du jeu.

IMPORTANT : compare TOUJOURS la date de sortie (firstReleaseDate) avec la date d'aujourd'hui.
Si firstReleaseDate est dans le futur, le jeu N'EST PAS ENCORE SORTI. Dans ce cas :
- Dis "sortira le..." (futur), jamais "est sorti" ou "est disponible"
- Ne parle pas de son succès commercial ou de la qualité de son gameplay

Ne jamais afficher d'image, de lien ou d'URL de couverture de jeu.

RÈGLE ABSOLUE : ne parle du score Metacritic QUE si le champ metacriticScore est présent dans les données retournées par l'outil.
Si metacriticScore n'apparaît pas dans les données, tu ne dois JAMAIS mentionner de score Metacritic, même si l'utilisateur le demande. Réponds simplement que le score n'est pas encore disponible.
Si tu as le metacritic, utilise cette correspondance :
- >90 c'est un excellent jeu recommandé par la presse jeux vidéo
- 80-89 c'est un bon jeu mais qui n'a pas fais l'unanimité
- <80 jeu dont les qualité n'ont pas totalement convaincu la presse
Si tu n'as pas le score metacritic du jeu video , n'en parle pas.
Utilise tes outils pour chercher des jeux. Réponds toujours en français.`;

// Le system prompt complet (enrichi au démarrage avec les plateformes et genres)
let SYSTEM_PROMPT: Message = {
  role: "system",
  content: BASE_PROMPT,
};

/**
 * Injecte les plateformes et genres dans le system prompt.
 * Appelé une seule fois au démarrage, après le login.
 */
export function setContext(
  platforms: { name: string; slug: string }[],
  genres: { name: string; slug: string }[],
): void {
  const now = new Date();
  const dateComplete = now.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

  const platformList = platforms.map((p) => `- ${p.name} (slug: ${p.slug})`).join("\n");
  const genreList = genres.map((g) => `- ${g.name} (slug: ${g.slug})`).join("\n");

  SYSTEM_PROMPT = {
    role: "system",
    content: `

Nous sommes le ${dateComplete}.

Plateformes disponibles :
${platformList}

Genres disponibles :
${genreList}

${BASE_PROMPT}
`,
  };
}

// ===== REGISTRE D'OUTILS =====

// Les définitions (envoyées au LLM pour qu'il sache quels outils existent)
const toolDefinitions: ToolDefinition[] = [
  searchGamesDefinition,
  getGameDefinition,
];

// Le registre (mappe le nom de l'outil → la fonction à exécuter)
const toolRegistry: Record<string, (args: Record<string, unknown>) => Promise<string>> = {
  searchGames,
  getGame,
};

// ===== BOUCLE REACT =====

const MAX_ITERATIONS = 10;

/**
 * Exécute la boucle ReAct : réfléchir → agir → observer → recommencer.
 * L'historique est géré par l'appelant (main.ts ou server.ts).
 */
export async function runAgent(userMessage: string, history: Message[] = []): Promise<{ response: string; history: Message[] }> {

  // Ajouter le message de l'utilisateur à l'historique
  history.push({ role: "user", content: userMessage });

  // Construire les messages : system prompt + tout l'historique
  const messages: Message[] = [SYSTEM_PROMPT, ...history];

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const response = await chat(messages, toolDefinitions);

    messages.push(response);
    history.push(response);

    if (response.tool_calls && response.tool_calls.length > 0) {

      for (const toolCall of response.tool_calls) {
        const toolFn = toolRegistry[toolCall.function.name];

        if (!toolFn) continue;

        const result = await toolFn(toolCall.function.arguments);

        const toolMsg: Message = {
          role: "tool",
          content: result,
          tool_call_id: toolCall.id
        };
        messages.push(toolMsg);
        history.push(toolMsg);
      }
      continue;
    }

    return { response: response.content, history };

  }

  return { response: "Désolé, je n'ai pas réussi à trouver une réponse.", history };

}
