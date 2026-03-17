/**
 * Découpe intelligente de fichiers PHP en chunks sémantiques.
 * Détecte les classes, méthodes, fonctions et code top-level
 * plutôt que de couper arbitrairement par nombre de lignes.
 */

// ===== TYPES =====

export interface PhpChunk {
  filePath: string;        // chemin relatif depuis la racine du projet
  type: "class" | "method" | "function" | "top-level";
  name: string;            // ex: "UserController", "UserController::index", "helper_func"
  startLine: number;
  endLine: number;
  content: string;         // code source brut du chunk
  context: string;         // namespace + use statements (pour enrichir l'embedding)
}

// Taille max d'un chunk en caractères (~2000 tokens)
const MAX_CHUNK_SIZE = 8000;

// ===== FONCTION PRINCIPALE =====

export function chunkPhpFile(filePath: string, fileContent: string): PhpChunk[] {
  const lines = fileContent.split("\n");
  const chunks: PhpChunk[] = [];

  // 1. Extraire le contexte du fichier (namespace + use)
  const context = extractFileContext(lines);

  // 2. Trouver les classes/interfaces/traits/enums
  const classBlocks = findClassBlocks(lines);

  // 3. Pour chaque classe, extraire les méthodes
  for (const block of classBlocks) {
    // Ajouter la signature de classe comme chunk (propriétés, constantes, sans méthodes)
    const methods = findMethodBlocks(lines, block.bodyStart, block.endLine);

    if (methods.length === 0) {
      // Classe sans méthodes → un seul chunk
      chunks.push({
        filePath,
        type: "class",
        name: block.name,
        startLine: block.startLine,
        endLine: block.endLine,
        content: extractLines(lines, block.startLine, block.endLine),
        context,
      });
    } else {
      // Ajouter le "squelette" de la classe (tout sauf les méthodes)
      const classHeader = extractClassHeader(lines, block, methods);
      if (classHeader.trim().length > 0) {
        chunks.push({
          filePath,
          type: "class",
          name: block.name,
          startLine: block.startLine,
          endLine: block.endLine,
          content: classHeader,
          context,
        });
      }

      // Chaque méthode comme chunk séparé
      for (const method of methods) {
        chunks.push({
          filePath,
          type: "method",
          name: `${block.name}::${method.name}`,
          startLine: method.startLine,
          endLine: method.endLine,
          content: extractLines(lines, method.startLine, method.endLine),
          context: `${context}\nclass ${block.name}`,
        });
      }
    }
  }

  // 4. Trouver les fonctions standalone (hors classes)
  const classRanges = classBlocks.map((b) => ({ start: b.startLine, end: b.endLine }));
  const standaloneFunctions = findStandaloneFunctions(lines, classRanges);

  for (const fn of standaloneFunctions) {
    chunks.push({
      filePath,
      type: "function",
      name: fn.name,
      startLine: fn.startLine,
      endLine: fn.endLine,
      content: extractLines(lines, fn.startLine, fn.endLine),
      context,
    });
  }

  // 5. Code top-level restant (config, includes, logique hors classe/fonction)
  const coveredLines = new Set<number>();
  for (const chunk of chunks) {
    for (let i = chunk.startLine; i <= chunk.endLine; i++) {
      coveredLines.add(i);
    }
  }
  // Les lignes de contexte (namespace/use) sont aussi couvertes
  for (let i = 1; i <= lines.length; i++) {
    const line = lines[i - 1]!;
    if (/^\s*(namespace|use)\s/.test(line) || /^\s*<\?php/.test(line)) {
      coveredLines.add(i);
    }
  }

  const topLevelRanges = findUncoveredRanges(lines.length, coveredLines);
  for (const range of topLevelRanges) {
    const content = extractLines(lines, range.start, range.end).trim();
    if (content.length > 10) {
      // Ignorer les lignes vides / accolades seules
      chunks.push({
        filePath,
        type: "top-level",
        name: `top-level:${range.start}-${range.end}`,
        startLine: range.start,
        endLine: range.end,
        content,
        context,
      });
    }
  }

  // 6. Découper les chunks trop gros
  const result: PhpChunk[] = [];
  for (const chunk of chunks) {
    if (chunk.content.length > MAX_CHUNK_SIZE) {
      result.push(...splitLargeChunk(chunk));
    } else {
      result.push(chunk);
    }
  }

  return result;
}

// ===== FONCTIONS UTILITAIRES =====

function extractFileContext(lines: string[]): string {
  const contextLines: string[] = [];
  for (const line of lines) {
    if (/^\s*(namespace|use)\s/.test(line)) {
      contextLines.push(line.trim());
    }
  }
  return contextLines.join("\n");
}

interface ClassBlock {
  name: string;
  startLine: number;  // ligne du "class Foo"
  bodyStart: number;  // ligne de l'accolade ouvrante
  endLine: number;    // ligne de l'accolade fermante
}

function findClassBlocks(lines: string[]): ClassBlock[] {
  const blocks: ClassBlock[] = [];
  const classRegex = /^\s*(?:abstract\s+|final\s+|readonly\s+)*(class|interface|trait|enum)\s+(\w+)/;

  for (let i = 0; i < lines.length; i++) {
    const match = classRegex.exec(lines[i]!);
    if (!match) continue;

    const name = match[2]!;
    const startLine = i + 1;

    // Trouver l'accolade ouvrante
    let bodyStart = -1;
    for (let j = i; j < lines.length; j++) {
      if (lines[j]!.includes("{")) {
        bodyStart = j + 1;
        break;
      }
    }
    if (bodyStart === -1) continue;

    // Trouver l'accolade fermante correspondante
    const endLine = findMatchingBrace(lines, bodyStart - 1);
    if (endLine === -1) continue;

    blocks.push({ name, startLine, bodyStart, endLine: endLine + 1 });
    i = endLine; // Sauter au-delà de la classe
  }

  return blocks;
}

interface MethodBlock {
  name: string;
  startLine: number;
  endLine: number;
}

function findMethodBlocks(lines: string[], classBodyStart: number, classEndLine: number): MethodBlock[] {
  const methods: MethodBlock[] = [];
  const methodRegex = /^\s*(?:public|protected|private|static|\s)*(function)\s+(\w+)\s*\(/;

  for (let i = classBodyStart - 1; i < classEndLine - 1; i++) {
    const match = methodRegex.exec(lines[i]!);
    if (!match) continue;

    const name = match[2]!;

    // Inclure le docblock au-dessus si présent
    let startLine = i + 1;
    let j = i - 1;
    while (j >= classBodyStart - 1 && /^\s*(\*|\/\*\*|\*\/|\/\/)/.test(lines[j]!)) {
      startLine = j + 1;
      j--;
    }

    // Trouver l'accolade ouvrante
    let braceStart = -1;
    for (let k = i; k < classEndLine - 1; k++) {
      if (lines[k]!.includes("{")) {
        braceStart = k;
        break;
      }
    }

    if (braceStart === -1) {
      // Méthode abstraite ou interface (pas d'accolade)
      let endIdx = i;
      for (let k = i; k < classEndLine - 1; k++) {
        if (lines[k]!.includes(";")) {
          endIdx = k;
          break;
        }
      }
      methods.push({ name, startLine, endLine: endIdx + 1 });
      continue;
    }

    const endLine = findMatchingBrace(lines, braceStart);
    if (endLine === -1) continue;

    methods.push({ name, startLine, endLine: endLine + 1 });
    i = endLine; // Sauter au-delà de la méthode
  }

  return methods;
}

function findStandaloneFunctions(
  lines: string[],
  classRanges: { start: number; end: number }[],
): MethodBlock[] {
  const functions: MethodBlock[] = [];
  const funcRegex = /^\s*function\s+(\w+)\s*\(/;

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;

    // Vérifier qu'on n'est pas dans une classe
    const inClass = classRanges.some((r) => lineNum >= r.start && lineNum <= r.end);
    if (inClass) continue;

    const match = funcRegex.exec(lines[i]!);
    if (!match) continue;

    const name = match[1]!;
    let startLine = lineNum;

    // Inclure le docblock
    let j = i - 1;
    while (j >= 0 && /^\s*(\*|\/\*\*|\*\/|\/\/)/.test(lines[j]!)) {
      startLine = j + 1;
      j--;
    }

    // Trouver l'accolade
    let braceStart = -1;
    for (let k = i; k < lines.length; k++) {
      if (lines[k]!.includes("{")) {
        braceStart = k;
        break;
      }
    }
    if (braceStart === -1) continue;

    const endLine = findMatchingBrace(lines, braceStart);
    if (endLine === -1) continue;

    functions.push({ name, startLine, endLine: endLine + 1 });
    i = endLine;
  }

  return functions;
}

/**
 * Trouve l'accolade fermante correspondant à la première { de la ligne donnée.
 * Retourne l'index de la ligne (0-based) ou -1.
 */
function findMatchingBrace(lines: string[], lineIndex: number): number {
  let depth = 0;
  let started = false;

  for (let i = lineIndex; i < lines.length; i++) {
    const line = lines[i]!;
    // Ignorer les strings (approximation simple)
    const cleaned = line.replace(/'[^']*'/g, "").replace(/"[^"]*"/g, "");

    for (const ch of cleaned) {
      if (ch === "{") {
        depth++;
        started = true;
      } else if (ch === "}") {
        depth--;
        if (started && depth === 0) {
          return i;
        }
      }
    }
  }

  return -1;
}

function extractLines(lines: string[], startLine: number, endLine: number): string {
  return lines.slice(startLine - 1, endLine).join("\n");
}

function extractClassHeader(
  lines: string[],
  block: ClassBlock,
  methods: MethodBlock[],
): string {
  // Prendre la partie de la classe hors des méthodes (propriétés, constantes, etc.)
  const headerLines: string[] = [];
  const methodRanges = methods.map((m) => ({ start: m.startLine, end: m.endLine }));

  for (let i = block.startLine; i <= block.endLine; i++) {
    const inMethod = methodRanges.some((r) => i >= r.start && i <= r.end);
    if (!inMethod) {
      headerLines.push(lines[i - 1]!);
    }
  }

  return headerLines.join("\n");
}

function findUncoveredRanges(
  totalLines: number,
  coveredLines: Set<number>,
): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  let rangeStart = -1;

  for (let i = 1; i <= totalLines; i++) {
    if (!coveredLines.has(i)) {
      if (rangeStart === -1) rangeStart = i;
    } else {
      if (rangeStart !== -1) {
        ranges.push({ start: rangeStart, end: i - 1 });
        rangeStart = -1;
      }
    }
  }

  if (rangeStart !== -1) {
    ranges.push({ start: rangeStart, end: totalLines });
  }

  return ranges;
}

function splitLargeChunk(chunk: PhpChunk): PhpChunk[] {
  const lines = chunk.content.split("\n");
  const parts: PhpChunk[] = [];
  const linesPerPart = Math.ceil(lines.length / Math.ceil(chunk.content.length / MAX_CHUNK_SIZE));

  for (let i = 0; i < lines.length; i += linesPerPart) {
    const partLines = lines.slice(i, i + linesPerPart);
    const partStart = chunk.startLine + i;
    const partEnd = Math.min(chunk.startLine + i + linesPerPart - 1, chunk.endLine);

    parts.push({
      ...chunk,
      name: `${chunk.name}:part${Math.floor(i / linesPerPart) + 1}`,
      startLine: partStart,
      endLine: partEnd,
      content: partLines.join("\n"),
    });
  }

  return parts;
}
