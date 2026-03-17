/**
 * Client pour l'API d'embeddings d'Ollama.
 * Utilise nomic-embed-text (768 dimensions) par défaut.
 */

import axios from "axios";

// ===== CONFIG =====

const OLLAMA_BASE = process.env.OLLAMA_URL || "http://localhost:11434";
const EMBED_MODEL = process.env.EMBED_MODEL || "nomic-embed-text";
const BATCH_SIZE = 20; // Nombre de textes par requête batch

// ===== FONCTIONS =====

/**
 * Génère des embeddings pour une liste de textes (documents à indexer).
 * Préfixe chaque texte avec "search_document: " pour nomic-embed-text.
 * Traite par batch pour éviter de surcharger Ollama.
 */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  const allEmbeddings: number[][] = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const prefixed = batch.map((t) => `search_document: ${t}`);

    const response = await axios.post(`${OLLAMA_BASE}/api/embed`, {
      model: EMBED_MODEL,
      input: prefixed,
    });

    const embeddings = response.data.embeddings as number[][];
    allEmbeddings.push(...embeddings);
  }

  return allEmbeddings;
}

/**
 * Génère un embedding pour une requête de recherche.
 * Préfixe avec "search_query: " pour nomic-embed-text.
 */
export async function embedQuery(query: string): Promise<number[]> {
  const response = await axios.post(`${OLLAMA_BASE}/api/embed`, {
    model: EMBED_MODEL,
    input: `search_query: ${query}`,
  });

  // L'API retourne un tableau même pour un seul input
  const embeddings = response.data.embeddings as number[][];
  return embeddings[0]!;
}

/**
 * Vérifie que le modèle d'embedding est disponible.
 */
export async function checkEmbedModel(): Promise<boolean> {
  try {
    await axios.post(`${OLLAMA_BASE}/api/embed`, {
      model: EMBED_MODEL,
      input: "test",
    });
    return true;
  } catch {
    return false;
  }
}

export function getEmbedModelName(): string {
  return EMBED_MODEL;
}
