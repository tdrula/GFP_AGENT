import axios from "axios";
import type { Message, ToolCall, ToolDefinition } from "./llm.js";

// ===== CONFIG =====

const OLLAMA_URL = `${process.env.OLLAMA_URL || "http://localhost:11434"}/api/chat`;
const MODEL = process.env.PHP_AGENT_MODEL || "qwen3-coder:30b";

// ===== FONCTION PRINCIPALE =====

/**
 * Envoie des messages à Ollama avec le modèle orienté code.
 * Même interface que llm.ts mais avec un modèle différent.
 */
export async function chatCode(messages: Message[], tools?: ToolDefinition[]): Promise<Message> {
  const body: Record<string, unknown> = {
    model: MODEL,
    stream: false,
    messages,
  };

  if (tools && tools.length > 0) {
    body.tools = tools;
  }

  const response = await axios.post(OLLAMA_URL, body);
  const msg = response.data.message;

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

  const result: Message = {
    role: "assistant",
    content: msg.content ?? "",
  };

  if (toolCalls) {
    result.tool_calls = toolCalls;
  }

  return result;
}

export function getModelName(): string {
  return MODEL;
}
