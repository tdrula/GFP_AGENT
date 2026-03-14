# Guide step by step — Construire un agent IA from scratch

## Architecture du projet

```
Agent/
├── src/
│   ├── llm.ts              ← Couche communication avec Ollama
│   ├── agent.ts            ← La boucle ReAct (cerveau de l'agent)
│   ├── main.ts             ← Point d'entrée (prompt interactif)
│   ├── tools/
│   │   ├── searchGames.ts  ← Outil : rechercher des jeux
│   │   └── getGame.ts      ← Outil : détail d'un jeu
├── package.json
└── tsconfig.json
```

---

## Prérequis

- Ollama installé et lancé (`brew services start ollama`)
- Modèle téléchargé (`ollama pull qwen2.5:14b`)
- API Symfony lancée (`make start` dans le projet Symfony)
- Dépendances installées (`npm install` dans ce dossier)

---

## Step 1 — Comprendre comment un agent fonctionne

Un agent c'est une **conversation en boucle** entre ton code et le LLM :

```
TON CODE                              LLM (Ollama)
   │                                      │
   │  1. Envoie les messages + outils     │
   │  ─────────────────────────────────►  │
   │                                      │  2. Le LLM réfléchit :
   │                                      │     "j'ai besoin de chercher
   │                                      │      des jeux PEGI 7 sur Switch"
   │  3. Reçoit : tool_call              │
   │  ◄─────────────────────────────────  │
   │                                      │
   │  4. TON CODE exécute l'outil         │
   │     (appel HTTP vers ton API)        │
   │                                      │
   │  5. Renvoie le résultat au LLM      │
   │  ─────────────────────────────────►  │
   │                                      │  6. Le LLM lit le résultat
   │                                      │     et formule la réponse
   │  7. Reçoit : réponse texte          │
   │  ◄─────────────────────────────────  │
   │                                      │
   │  8. Affiche à l'utilisateur          │
```

Le truc clé : **le LLM n'exécute jamais rien lui-même**. Il dit juste "appelle tel outil
avec tels arguments". C'est ton code qui fait l'appel HTTP, et qui renvoie le résultat.

---

## Step 2 — Comprendre l'API d'Ollama

Ollama expose une API REST sur `http://localhost:11434`.

L'endpoint principal :

```
POST http://localhost:11434/api/chat
```

### Body de la requête :

```json
{
  "model": "qwen2.5:14b",
  "stream": false,
  "messages": [
    { "role": "system", "content": "Tu es un assistant..." },
    { "role": "user", "content": "Trouve-moi des jeux pour enfant" }
  ],
  "tools": [...]
}
```

- **messages** : l'historique de la conversation (comme un chat)
- **tools** : la liste des outils que le LLM peut utiliser
- **stream: false** : on attend la réponse complète d'un coup

### Tester avec curl (sans outils) :

```bash
curl http://localhost:11434/api/chat -d '{
  "model": "qwen2.5:14b",
  "stream": false,
  "messages": [
    { "role": "user", "content": "Dis bonjour en français" }
  ]
}'
```

### Tester avec un outil :

```bash
curl http://localhost:11434/api/chat -d '{
  "model": "qwen2.5:14b",
  "stream": false,
  "messages": [
    { "role": "user", "content": "Cherche des jeux PEGI 7 sur Switch" }
  ],
  "tools": [
    {
      "type": "function",
      "function": {
        "name": "searchGames",
        "description": "Recherche des jeux vidéo",
        "parameters": {
          "type": "object",
          "properties": {
            "pegiRating": { "type": "number", "description": "Rating PEGI" },
            "platformSlug": { "type": "string", "description": "Slug plateforme" }
          }
        }
      }
    }
  ]
}'
```

La réponse contiendra `tool_calls` au lieu de `content` :

```json
{
  "message": {
    "role": "assistant",
    "content": "",
    "tool_calls": [
      {
        "function": {
          "name": "searchGames",
          "arguments": { "pegiRating": 7, "platformSlug": "nintendo-switch" }
        }
      }
    ]
  }
}
```

Le LLM a compris qu'il devait utiliser l'outil et a choisi les bons arguments.

---

## Step 3 — Coder `src/llm.ts`

Ce fichier fait UNE chose : envoyer des messages à Ollama et retourner la réponse.

### 3.1 — Les types

D'abord, définis les types TypeScript dont tu auras besoin :

```typescript
// Un message dans la conversation
interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ToolCall[];     // Présent quand le LLM veut utiliser un outil
  tool_call_id?: string;       // Présent quand on retourne le résultat d'un outil
}

// Un appel d'outil demandé par le LLM
interface ToolCall {
  id: string;
  function: {
    name: string;                       // Nom de l'outil à appeler
    arguments: Record<string, unknown>; // Arguments choisis par le LLM
  };
}

// La définition d'un outil (ce qu'on envoie au LLM pour qu'il sache quoi utiliser)
interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;  // JSON Schema des arguments
  };
}
```

Les 4 rôles de messages :
- **system** : les instructions initiales ("Tu es un assistant de jeux vidéo...")
- **user** : ce que l'utilisateur dit
- **assistant** : ce que le LLM répond
- **tool** : le résultat d'un outil qu'on renvoie au LLM

### 3.2 — La fonction chat()

Ensuite, code une fonction `chat()` qui :
1. Prend en entrée un tableau de `Message[]` et optionnellement des `ToolDefinition[]`
2. Fait un POST vers `http://localhost:11434/api/chat` avec axios
3. Retourne un `Message` (la réponse du LLM)

```typescript
async function chat(messages: Message[], tools?: ToolDefinition[]): Promise<Message> {
  // 1. POST vers Ollama
  // 2. Extraire response.data.message
  // 3. Transformer les tool_calls si présents (Ollama retourne les arguments
  //    parfois en string, parfois en objet — il faut normaliser)
  // 4. Retourner un Message avec role "assistant"
}
```

Point d'attention : les `tool_calls` d'Ollama ont ce format :
```json
{ "function": { "name": "xxx", "arguments": {...} } }
```
Il faut leur ajouter un `id` (ex: `"call_0"`, `"call_1"`) car on en aura besoin
pour renvoyer les résultats.

### 3.3 — Exporter

Exporte les types ET la fonction `chat` pour les utiliser dans les autres fichiers.

---

## Step 4 — Coder `src/tools/searchGames.ts`

Ce fichier contient DEUX choses :

### 4.1 — La définition de l'outil (pour le LLM)

C'est un objet `ToolDefinition` qui décrit l'outil au LLM.
Le LLM lit cette description pour décider QUAND utiliser l'outil et QUELS arguments passer.

Plus ta description est claire, mieux le LLM utilise l'outil.

```typescript
export const searchGamesDefinition: ToolDefinition = {
  type: "function",
  function: {
    name: "searchGames",
    description: "Recherche des jeux vidéo. Peut filtrer par plateforme, genre, PEGI, Metacritic, statut et titre.",
    parameters: {
      type: "object",
      properties: {
        title:         { type: "string", description: "Recherche par titre (partiel)" },
        platformSlug:  { type: "string", description: "Slug plateforme (ex: ps5, nintendo-switch, xbox-series-xs, pc-windows, nintendo-switch-2)" },
        genreSlug:     { type: "string", description: "Slug genre (ex: adventure, role-playing-rpg, shooter, sport, puzzle, racing, strategy)" },
        pegiRating:    { type: "number", description: "Rating PEGI : 3, 7, 12, 16 ou 18" },
        metacriticMin: { type: "number", description: "Score Metacritic minimum (0-100)" },
        status:        { type: "string", description: "Statut : released, upcoming, early_access, rumored" },
      }
    }
  }
};
```

### 4.2 — La fonction d'exécution (pour ton code)

C'est la fonction qui s'exécute QUAND le LLM demande à utiliser l'outil.
Elle reçoit les arguments choisis par le LLM et retourne un string (le résultat).

Ce qu'elle doit faire :
1. Transformer les arguments en query params pour ton API Symfony
   - `platformSlug` → `?gamePlatforms.platform.slug=xxx`
   - `genreSlug` → `?genres.slug=xxx`
   - `pegiRating` → `?pegiRating=xxx`
   - `metacriticMin` → `?metacriticScore[gte]=xxx`
   - `title` → `?title=xxx`
   - `status` → `?status=xxx`
2. Faire un GET vers `http://localhost:8888/api/games` avec ces params
3. Extraire les jeux de la réponse (attention au format hydra : `response.data["hydra:member"]`)
4. Résumer les données (on n'envoie pas TOUT au LLM, juste les champs utiles, limité à 10 jeux)
5. Retourner le résultat en JSON string

---

## Step 5 — Coder `src/tools/getGame.ts`

Même structure que searchGames, mais plus simple :

### 5.1 — Définition

Un seul paramètre requis : `id` (number).

### 5.2 — Exécution

1. GET vers `http://localhost:8888/api/games/{id}`
2. Extraire les champs utiles (title, summary, pegiRating, metacriticScore, platforms, genres, etc.)
3. Retourner en JSON string

---

## Step 6 — Coder `src/agent.ts` (le coeur)

C'est LA boucle ReAct. Le fichier le plus important.

### 6.1 — Le system prompt

C'est l'instruction initiale qui dit au LLM QUI il est et COMMENT se comporter :

```
Tu es un assistant spécialisé dans les jeux vidéo.
Tu aides les parents à trouver des jeux adaptés à l'âge de leurs enfants.
Tu utilises le système de classification PEGI pour recommander des jeux appropriés.

Correspondance âge → PEGI :
- Enfant < 7 ans → PEGI 3
- Enfant 7-11 ans → PEGI 3 ou PEGI 7
- Enfant 12-15 ans → PEGI 3, 7 ou 12
- Ado 16-17 ans → PEGI 3, 7, 12 ou 16
- Adulte 18+ → tous les PEGI

Utilise tes outils pour chercher des jeux. Réponds toujours en français.
```

### 6.2 — La boucle

```
function runAgent(userMessage):
  1. Créer le tableau messages = [system prompt, user message]
  2. BOUCLE (max 10 itérations pour éviter l'infini) :
     a. Appeler chat(messages, tools)
     b. Ajouter la réponse du LLM à messages
     c. SI la réponse contient des tool_calls :
        - Pour chaque tool_call :
          - Identifier l'outil (par son nom)
          - Exécuter la fonction correspondante avec les arguments
          - Ajouter le résultat comme message role "tool"
        - CONTINUER la boucle (retour à l'étape a)
     d. SINON (réponse texte, pas de tool_calls) :
        - C'est la réponse finale → RETOURNER le contenu
  3. Si on sort de la boucle → retourner un message d'erreur
```

Le message "tool" qu'on renvoie a ce format :
```typescript
{
  role: "tool",
  content: "le résultat JSON de l'outil",
  tool_call_id: "call_0"  // doit correspondre à l'id du tool_call
}
```

### 6.3 — Le registre d'outils

Un objet qui mappe les noms d'outils aux fonctions :

```typescript
const toolRegistry = {
  searchGames: searchGames,
  getGame: getGame,
};
```

Quand le LLM dit `tool_call.function.name = "searchGames"`, tu fais :
```typescript
const result = await toolRegistry["searchGames"](arguments);
```

---

## Step 7 — Coder `src/main.ts` (point d'entrée)

Un script interactif qui :
1. Affiche un prompt dans le terminal
2. Lit l'input de l'utilisateur (module `readline` natif de Node.js)
3. Appelle `runAgent(input)`
4. Affiche la réponse
5. Recommence (boucle infinie jusqu'à "quit" ou "exit")

Pour lire l'input, utilise le module natif `readline` de Node :
```typescript
import * as readline from "readline";

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.question("Toi > ", async (input) => {
  // traiter l'input
});
```

---

## Step 8 — Configurer le lancement

Dans `package.json`, ajouter le script :
```json
{
  "scripts": {
    "dev": "npx tsx src/main.ts"
  }
}
```

`tsx` permet d'exécuter du TypeScript directement sans compilation.

---

## Step 9 — Tester

```bash
cd /Users/sundrake/Documents/Agent
npm run dev
```

Tests à faire :
1. "Bonjour" → l'agent répond sans utiliser d'outil
2. "Quels jeux sont disponibles sur PS5 ?" → l'agent appelle searchGames
3. "Mon fils a 8 ans, il veut un jeu d'aventure sur Switch" → l'agent déduit PEGI ≤ 7, genre adventure, plateforme switch
4. "Donne-moi plus de détails sur le premier jeu" → l'agent appelle getGame

---

## Ordre de développement recommandé

1. `src/llm.ts` — Commence par là, teste avec un curl avant
2. `src/tools/searchGames.ts` — Ton premier outil
3. `src/tools/getGame.ts` — Deuxième outil (copier/adapter)
4. `src/agent.ts` — La boucle qui relie tout
5. `src/main.ts` — L'interface terminal

---

## Commandes utiles

```bash
# Vérifier qu'Ollama tourne
ollama list

# Tester Ollama en direct
ollama run qwen2.5:14b "Dis bonjour"

# Lancer l'API Symfony
cd /Users/sundrake/Documents/Symfony && make start

# Tester l'API directement
curl http://localhost:8888/api/games?pegiRating=7 -H "Accept: application/json"

# Lancer l'agent
cd /Users/sundrake/Documents/Agent && npm run dev

# Arrêter Ollama (libérer la RAM)
ollama stop qwen2.5:14b
```

---

## Résumé des concepts clés

| Concept | Explication |
|---|---|
| **Tool calling** | Le LLM ne fait rien, il DEMANDE à ton code d'exécuter un outil |
| **ReAct loop** | Boucle : réfléchir → agir → observer → recommencer |
| **System prompt** | Les instructions qui définissent le comportement du LLM |
| **Messages** | L'historique complet de la conversation (le LLM n'a pas de mémoire, il relit tout à chaque fois) |
| **Tool definition** | La description JSON d'un outil pour que le LLM sache l'utiliser |
| **Tool result** | Le résultat qu'on renvoie au LLM après avoir exécuté un outil |
