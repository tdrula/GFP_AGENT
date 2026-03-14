# Instructions : Intégration de l'agent dans l'app mobile

## Objectif

Transformer l'agent IA (actuellement en CLI via `main.ts`) en **serveur HTTP** pour que le front React Native puisse communiquer avec lui via une API REST.

## Ce qui existe déjà

L'agent fonctionne en terminal :
- `main.ts` — Interface readline (terminal interactif)
- `agent.ts` — Boucle ReAct (réfléchir → agir → observer) avec historique de conversation
- `llm.ts` — Communication avec Ollama (localhost:11434, modèle qwen2.5:7b)
- `api.ts` — Communication avec l'API Symfony (login JWT, getPlatforms, getGenres)
- `tools/searchGames.ts` — Outil de recherche de jeux avec filtres
- `tools/getGame.ts` — Outil de détail d'un jeu par ID

Le flow actuel : `main.ts` → `readline` → `runAgent(input)` → réponse affichée dans le terminal.

## Ce qu'il faut faire

### Étape 1 : Créer `src/server.ts`

Un serveur Express qui expose l'agent comme API REST. Il remplace `main.ts` comme point d'entrée.

**Dépendances à installer :**
```bash
npm install express
npm install -D @types/express
```

**Script à ajouter dans `package.json` :**
```json
"server": "npx tsx src/server.ts"
```

**Le serveur doit :**
1. Importer `express`, `runAgent`, `setContext`, `login`, `getPlatforms`, `getGenres`
2. Créer une app Express avec `express.json()` comme middleware
3. Exposer `POST /chat` qui :
   - Reçoit `{ "message": "..." }` dans le body
   - Appelle `runAgent(message)`
   - Retourne `{ "answer": "..." }`
   - Gère les erreurs (400 si pas de message, 500 si erreur agent)
4. Exposer `GET /health` qui retourne `{ "status": "ok" }`
5. Au démarrage : login → charger plateformes/genres → setContext → écouter sur port 3001, host `0.0.0.0`

**Pourquoi `0.0.0.0` :** Le téléphone est sur le même WiFi que l'ordi. `localhost` ne serait accessible que depuis l'ordi lui-même. `0.0.0.0` écoute sur toutes les interfaces réseau.

**Port :** 3001 (l'API Symfony est sur 8888, Ollama sur 11434).

### Étapes suivantes (pas maintenant)

Après que `server.ts` fonctionne, on implémentera côté front React Native (`/Users/sundrake/WebstormProjects/Front`) :
- `src/services/agent.ts` — Service qui appelle `POST http://<ip>:3001/chat`
- `src/components/ChatBubble.tsx` — Bulle flottante + fenêtre de chat overlay
- Modification de `app/(app)/_layout.tsx` — Ajouter `<ChatBubble />` en overlay

## Architecture réseau

```
Téléphone (app React Native)
    |
    |  POST http://192.168.x.x:3001/chat  { "message": "..." }
    v
Ordinateur (serveur Agent - Express port 3001)
    |
    |  POST http://localhost:11434/api/chat  (boucle ReAct avec Ollama)
    |  GET  http://localhost:8888/api/games  (tools searchGames/getGame)
    v
Ollama (LLM local) + API Symfony (données jeux)
```

## Approche pédagogique

Le développeur code tout à la main ligne par ligne. Chaque ligne de code doit être commentée avec l'explication de ce qu'elle fait (argument et utilité). Le code doit être commenté (non exécutable avec `//`) pour que le développeur décommente au fur et à mesure qu'il comprend.
