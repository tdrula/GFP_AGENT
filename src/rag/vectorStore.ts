/**
 * Store vectoriel local basé sur un fichier JSON.
 * Gère l'indexation incrémentale (basée sur mtime) et la recherche par similarité cosinus.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { chunkPhpFile } from "./phpChunker.js";
import { embedTexts } from "./embeddings.js";

// ===== TYPES =====

interface StoredChunk {
  name: string;
  type: string;
  startLine: number;
  endLine: number;
  content: string;
  embedding: number[];
}

interface FileEntry {
  mtimeMs: number;
  chunks: StoredChunk[];
}

interface VectorStoreData {
  version: 1;
  model: string;
  indexedAt: string;
  files: Record<string, FileEntry>;
}

export interface IndexResult {
  totalFiles: number;
  totalChunks: number;
  newlyIndexed: number;
  removed: number;
  unchanged: number;
  errors: string[];
}

export interface SearchResult {
  filePath: string;
  name: string;
  type: string;
  startLine: number;
  endLine: number;
  content: string;
  score: number;
}

export interface StoreStats {
  totalFiles: number;
  totalChunks: number;
  indexedAt: string | null;
  storeSize: number;
}

// ===== CONFIG =====

const STORE_FILE = ".php-agent-vectors.json";
const EMBED_MODEL = process.env.EMBED_MODEL || "nomic-embed-text";
const SKIP_DIRS = new Set([".git", "node_modules", "vendor", ".idea", "cache", "var", "logs", "public/build", "tests/fixtures"]);

let projectRoot = "";
let store: VectorStoreData | null = null;

// ===== SETTERS =====

export function setProjectRoot(root: string): void {
  projectRoot = root;
  store = null; // Forcer le rechargement
}

// ===== FONCTIONS UTILITAIRES =====

function getStorePath(): string {
  return path.join(projectRoot, STORE_FILE);
}

function loadStore(): VectorStoreData {
  if (store) return store;

  const storePath = getStorePath();
  if (fs.existsSync(storePath)) {
    try {
      const content = fs.readFileSync(storePath, "utf-8");
      const data = JSON.parse(content) as VectorStoreData;

      // Invalider si le modèle a changé
      if (data.model !== EMBED_MODEL) {
        console.log(`  ⚠️  Modèle d'embedding changé (${data.model} → ${EMBED_MODEL}), ré-indexation complète.`);
        store = createEmptyStore();
        return store;
      }

      store = data;
      return store;
    } catch {
      // Fichier corrompu
    }
  }

  store = createEmptyStore();
  return store;
}

function createEmptyStore(): VectorStoreData {
  return {
    version: 1,
    model: EMBED_MODEL,
    indexedAt: new Date().toISOString(),
    files: {},
  };
}

function saveStore(): void {
  if (!store) return;
  store.indexedAt = new Date().toISOString();
  fs.writeFileSync(getStorePath(), JSON.stringify(store), "utf-8");
}

function findPhpFiles(dir: string, depth = 0): string[] {
  if (depth > 10) return [];
  const results: string[] = [];

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (entry.name.startsWith(".") && entry.isDirectory()) continue;
    if (SKIP_DIRS.has(entry.name)) continue;

    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      results.push(...findPhpFiles(fullPath, depth + 1));
    } else if (entry.isFile() && entry.name.endsWith(".php")) {
      results.push(fullPath);
    }
  }

  return results;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    const ai = a[i]!;
    const bi = b[i]!;
    dot += ai * bi;
    normA += ai * ai;
    normB += bi * bi;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

// ===== INDEXATION =====

export async function indexProject(forceReindex = false): Promise<IndexResult> {
  const data = loadStore();

  const phpFiles = findPhpFiles(projectRoot);
  const currentPaths = new Set(phpFiles.map((f) => path.relative(projectRoot, f)));

  const result: IndexResult = {
    totalFiles: phpFiles.length,
    totalChunks: 0,
    newlyIndexed: 0,
    removed: 0,
    unchanged: 0,
    errors: [],
  };

  // Supprimer les fichiers qui n'existent plus
  for (const storedPath of Object.keys(data.files)) {
    if (!currentPaths.has(storedPath)) {
      delete data.files[storedPath];
      result.removed++;
    }
  }

  // Indexer les fichiers nouveaux ou modifiés
  const toIndex: { relativePath: string; fullPath: string }[] = [];

  for (const fullPath of phpFiles) {
    const relativePath = path.relative(projectRoot, fullPath);
    const stat = fs.statSync(fullPath);

    const existing = data.files[relativePath];
    if (!forceReindex && existing && existing.mtimeMs === stat.mtimeMs) {
      result.unchanged++;
      result.totalChunks += existing.chunks.length;
      continue;
    }

    toIndex.push({ relativePath, fullPath });
  }

  // Chunker + embedder par batch
  if (toIndex.length > 0) {
    console.log(`  📊 ${toIndex.length} fichier(s) à indexer...`);

    for (const file of toIndex) {
      try {
        const content = fs.readFileSync(file.fullPath, "utf-8");
        const stat = fs.statSync(file.fullPath);

        const chunks = chunkPhpFile(file.relativePath, content);

        if (chunks.length === 0) {
          data.files[file.relativePath] = { mtimeMs: stat.mtimeMs, chunks: [] };
          result.newlyIndexed++;
          continue;
        }

        // Préparer les textes pour l'embedding (contexte + contenu)
        const textsToEmbed = chunks.map((c) => {
          const header = `File: ${c.filePath} | ${c.type}: ${c.name}`;
          return c.context ? `${header}\n${c.context}\n${c.content}` : `${header}\n${c.content}`;
        });

        const embeddings = await embedTexts(textsToEmbed);

        const storedChunks: StoredChunk[] = chunks.map((c, i) => ({
          name: c.name,
          type: c.type,
          startLine: c.startLine,
          endLine: c.endLine,
          content: c.content,
          embedding: embeddings[i]!,
        }));

        data.files[file.relativePath] = {
          mtimeMs: stat.mtimeMs,
          chunks: storedChunks,
        };

        result.newlyIndexed++;
        result.totalChunks += storedChunks.length;
      } catch (err: any) {
        result.errors.push(`${file.relativePath}: ${err.message}`);
      }
    }
  }

  // Recompter les chunks totaux
  result.totalChunks = 0;
  for (const entry of Object.values(data.files)) {
    result.totalChunks += entry.chunks.length;
  }

  saveStore();
  return result;
}

// ===== RECHERCHE =====

export function search(queryEmbedding: number[], topK: number): SearchResult[] {
  const data = loadStore();
  const scored: SearchResult[] = [];

  for (const [filePath, entry] of Object.entries(data.files)) {
    for (const chunk of entry.chunks) {
      if (chunk.embedding.length === 0) continue;

      const score = cosineSimilarity(queryEmbedding, chunk.embedding);
      scored.push({
        filePath,
        name: chunk.name,
        type: chunk.type,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        content: chunk.content,
        score,
      });
    }
  }

  // Trier par score décroissant
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, topK);
}

// ===== STATS =====

export function getStats(): StoreStats {
  const data = loadStore();
  let totalChunks = 0;
  const totalFiles = Object.keys(data.files).length;

  for (const entry of Object.values(data.files)) {
    totalChunks += entry.chunks.length;
  }

  const storePath = getStorePath();
  let storeSize = 0;
  if (fs.existsSync(storePath)) {
    storeSize = fs.statSync(storePath).size;
  }

  return {
    totalFiles,
    totalChunks,
    indexedAt: data.indexedAt,
    storeSize,
  };
}
