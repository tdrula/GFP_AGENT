# Les bases TypeScript pour ce projet

Ce doc couvre uniquement ce dont tu as besoin pour coder l'agent. Pas de théorie inutile.

---

## 1. Types de base

TypeScript = JavaScript + des types. Tu dis au code quel type de données tu manipules.

```typescript
const name: string = "Zelda";       // du texte
const age: number = 9;              // un nombre
const isChild: boolean = true;      // vrai ou faux
```

Si tu mets le mauvais type, TS te crie dessus AVANT l'exécution (contrairement à JS qui plante au runtime).

---

## 2. Interfaces

Une interface décrit la **forme** d'un objet. C'est comme un contrat : "cet objet DOIT avoir ces champs".

```typescript
interface Message {
  role: string;
  content: string;
}

// OK ✅
const msg: Message = { role: "user", content: "Bonjour" };

// Erreur ❌ — il manque "content"
const bad: Message = { role: "user" };
```

### Propriétés optionnelles avec `?`

Le `?` rend un champ facultatif :

```typescript
interface Message {
  role: string;
  content: string;
  tool_calls?: ToolCall[];   // peut être présent ou non
}

// OK ✅ — tool_calls est optionnel
const msg: Message = { role: "user", content: "Bonjour" };
```

---

## 3. Union types `|`

Le `|` veut dire "OU". Le champ accepte plusieurs valeurs possibles :

```typescript
// role ne peut être QUE l'une de ces 4 valeurs
role: "system" | "user" | "assistant" | "tool"

role = "user";      // OK ✅
role = "banana";    // Erreur ❌
```

---

## 4. `const` vs `let`

```typescript
const x = 5;    // ne peut JAMAIS être réassigné
let y = 5;      // peut être réassigné plus tard

x = 10;  // Erreur ❌
y = 10;  // OK ✅
```

Règle simple : utilise `const` par défaut, `let` uniquement si tu dois réassigner.

---

## 5. Fonctions

### Déclaration classique

```typescript
function add(a: number, b: number): number {
  return a + b;
}
```

- `a: number` → le paramètre `a` est un nombre
- `: number` après les `()` → la fonction retourne un nombre

### Paramètre optionnel

```typescript
function greet(name: string, title?: string): string {
  // title peut être undefined
}
```

### Arrow function (fonction fléchée)

Syntaxe plus courte, très utilisée dans les `.map()`, `.forEach()`, etc.

```typescript
// Fonction classique
function double(n: number): number {
  return n * 2;
}

// Même chose en arrow function
const double = (n: number): number => {
  return n * 2;
};

// Version ultra-courte (1 seule expression → return implicite)
const double = (n: number): number => n * 2;
```

---

## 6. `async` / `await` / `Promise`

Quand tu fais un appel HTTP (vers Ollama ou ton API), la réponse n'arrive pas instantanément.
`async/await` te permet d'**attendre** la réponse sans bloquer tout le programme.

```typescript
// Sans async/await (promesses brutes) — illisible
function fetchData() {
  axios.get(url).then((response) => {
    console.log(response.data);
  });
}

// Avec async/await — lisible ✅
async function fetchData() {
  const response = await axios.get(url);  // attend la réponse
  console.log(response.data);             // puis continue
}
```

- `async` devant la fonction → "cette fonction contient des opérations asynchrones"
- `await` devant l'appel → "attends que ça finisse avant de passer à la ligne suivante"
- `Promise<Message>` → "cette fonction retournera un Message... mais plus tard"

```typescript
async function chat(messages: Message[]): Promise<Message> {
  const response = await axios.post(url, body);  // attend la réponse d'Ollama
  return { role: "assistant", content: response.data.message.content };
}
```

---

## 7. `Record<string, unknown>`

C'est un type pour les objets dont tu ne connais pas la forme exacte à l'avance.

```typescript
// Un objet avec des clés string et des valeurs de type inconnu
const params: Record<string, unknown> = {
  pegiRating: 7,
  platformSlug: "ps5",
};

// Équivalent à écrire :
const params: { [key: string]: unknown } = { ... };
```

`unknown` = "je ne sais pas encore quel type c'est". Plus sûr que `any`.

---

## 8. `any`

`any` désactive le typage. C'est le "je m'en fiche du type".

```typescript
const data: any = response.data;
data.whatever.you.want;  // TS ne vérifie rien
```

À utiliser avec parcimonie. Dans ce projet, on l'utilise pour les réponses d'Ollama
dont la structure n'est pas typée.

---

## 9. `import` / `export`

Pour découper le code en fichiers et les relier.

```typescript
// === dans llm.ts ===
export interface Message { ... }         // on EXPORTE le type
export async function chat() { ... }     // on EXPORTE la fonction

// === dans agent.ts ===
import { chat } from "./llm.js";         // on IMPORTE la fonction
import type { Message } from "./llm.js"; // on IMPORTE le type
```

- `export` → "ce truc est disponible pour les autres fichiers"
- `import { x } from "./fichier.js"` → "je veux utiliser x depuis ce fichier"
- `import type` → import uniquement pour le typage (disparaît à la compilation)
- `.js` dans les imports → obligatoire avec notre config (même si le fichier est `.ts`)

---

## 10. Array methods : `map` et `forEach`

### `.map()` — transforme chaque élément

Retourne un NOUVEAU tableau avec les éléments transformés.

```typescript
const numbers = [1, 2, 3];
const doubled = numbers.map((n) => n * 2);
// doubled = [2, 4, 6]

// Cas réel dans le projet : transformer les tool_calls d'Ollama
const toolCalls = msg.tool_calls.map((tc: any, index: number) => ({
  id: `call_${index}`,
  function: {
    name: tc.function.name,
    arguments: tc.function.arguments,
  },
}));
```

### `.forEach()` — fait quelque chose pour chaque élément

Ne retourne rien, juste exécute du code.

```typescript
const games = ["Zelda", "Mario", "Kirby"];
games.forEach((game) => {
  console.log(game);
});
```

### `for...of` — alternative à forEach

```typescript
for (const game of games) {
  console.log(game);
}
```

Avantage : tu peux utiliser `await` dedans (pas dans `.forEach()`).

```typescript
// ✅ fonctionne
for (const tc of toolCalls) {
  const result = await executeToolCall(tc);
}

// ❌ ne fonctionne PAS comme attendu (les await sont ignorés)
toolCalls.forEach(async (tc) => {
  const result = await executeToolCall(tc);
});
```

---

## 11. Template literals (backticks)

Les backticks `` ` `` permettent d'insérer des variables dans du texte :

```typescript
const id = 42;
const url = `http://localhost:8888/api/games/${id}`;
// → "http://localhost:8888/api/games/42"

const index = 0;
const callId = `call_${index}`;
// → "call_0"
```

---

## 12. `typeof`

Vérifie le type d'une valeur au runtime :

```typescript
typeof "hello"  // → "string"
typeof 42       // → "number"
typeof {}       // → "object"

// Cas réel : Ollama retourne les arguments parfois en string, parfois en objet
if (typeof tc.function.arguments === "string") {
  // c'est un string → il faut le parser
  JSON.parse(tc.function.arguments);
} else {
  // c'est déjà un objet → on le garde tel quel
  tc.function.arguments;
}
```

---

## 13. `??` (nullish coalescing)

"Si la valeur de gauche est `null` ou `undefined`, utilise celle de droite."

```typescript
const content = msg.content ?? "";
// Si msg.content est null ou undefined → content = ""
// Sinon → content = msg.content
```

---

## 14. Résumé des concepts par fichier

| Fichier | Concepts utilisés |
|---------|-------------------|
| `llm.ts` | interface, export, async/await, axios.post, Record, any, map, typeof, ?? |
| `searchGames.ts` | export, async/await, axios.get, Record, map, template literals |
| `getGame.ts` | export, async/await, axios.get, Record, template literals |
| `agent.ts` | import, async/await, for...of, if/else, array push |
| `main.ts` | import, readline, async/await, console.log |
