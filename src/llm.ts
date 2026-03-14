import axios from "axios";

// ===== TYPES =====

// Un message dans la conversation
export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ToolCall[];    // Présent quand le LLM veut utiliser un outil
  tool_call_id?: string;      // Présent quand on retourne le résultat d'un outil
}

// Un appel d'outil demandé par le LLM
export interface ToolCall {
  id: string;
  function: {
    name: string;
    arguments: Record<string, unknown>;
  };
}

// La définition d'un outil (ce qu'on envoie au LLM)
export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

// ===== CONFIG =====

const OLLAMA_URL = `${process.env.OLLAMA_URL || "http://localhost:11434"}/api/chat`;
const MODEL = "qwen2.5:14b";

// ===== FONCTION PRINCIPALE =====

/**
 * Envoie des messages à Ollama et retourne la réponse du LLM.
 *
 * TODO :
 * 1. Faire un POST vers OLLAMA_URL avec axios
 *    - body : { model, stream: false, messages, tools (si fournis) }
 * 2. Extraire response.data.message
 * 3. Si tool_calls présents : normaliser les arguments
 *    (Ollama retourne parfois les arguments en string, parfois en objet)
 *    et ajouter un id à chaque tool_call ("call_0", "call_1", ...)
 * 4. Retourner un Message avec role "assistant"
 */
export async function chat(messages: Message[], tools?: ToolDefinition[]): Promise<Message> {

  // --- Étape 1 : Construire le body de la requête ---
  const body: Record<string, unknown> = {
    model: MODEL,
    stream: false,
    messages,
  };

  if (tools && tools.length > 0) {
    body.tools = tools;
  }

  // --- Étape 2 : Envoyer la requête POST à Ollama ---
  const response = await axios.post(OLLAMA_URL, body);

  // --- Étape 3 : Extraire le message de la réponse ---
  const msg = response.data.message;

  // --- Étape 4 : Normaliser les tool_calls (si présents) ---
  let toolCalls: ToolCall[] | undefined;

  if (msg.tool_calls && msg.tool_calls.length > 0) {
    toolCalls = msg.tool_calls.map((tc: any, index: number) => ({
      id: `call_${index}`,
      function: {
        name: tc.function.name,
        arguments:
          typeof tc.function.arguments === "string"
            ? JSON.parse(tc.function.arguments)
            : tc.function.arguments,
      },
    }));
  }

  // --- Étape 5 : Retourner un Message propre ---
  const result: Message = {
    role: "assistant",
    content: msg.content ?? "",
  };

  if (toolCalls) {
    result.tool_calls = toolCalls;
  }

  return result;
}
