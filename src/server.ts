import express from "express";
import crypto from "node:crypto";
import { runAgent } from "./agent.js";
import { setContext } from "./agent.js";
import { runPhpAgent, initPhpAgent } from "./phpAgent.js";
import type { Message } from "./llm.js";
import { login, getPlatforms, getGenres } from "./api.js";

const app = express();
app.use(express.json());

// Store des sessions en mémoire
const sessions = new Map<string, Message[]>();
const phpSessions = new Map<string, Message[]>();

// ===== ENDPOINTS =====

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.post("/chat", async (req, res) => {
  const { message, sessionId: incomingSessionId } = req.body as {
    message?: string;
    sessionId?: string;
  };

  if (!message) {
    res.status(400).json({ error: "Le champ 'message' est requis." });
    return;
  }

  const sessionId = incomingSessionId || crypto.randomUUID();
  const history = sessions.get(sessionId) ?? [];

  try {
    const result = await runAgent(message, history);
    sessions.set(sessionId, result.history);
    res.json({ sessionId, response: result.response });
  } catch (err: any) {
    console.error("Erreur runAgent :", err.message);
    res.status(500).json({ error: "Erreur interne de l'agent." });
  }
});

// ===== PHP CODE REVIEW ENDPOINTS =====

app.post("/php/init", (req, res) => {
  const { projectPath } = req.body as { projectPath?: string };

  if (!projectPath) {
    res.status(400).json({ error: "Le champ 'projectPath' est requis." });
    return;
  }

  const { hasCachedContext } = initPhpAgent(projectPath);
  res.json({ status: "ok", projectPath, hasCachedContext });
});

app.post("/php/chat", async (req, res) => {
  const { message, sessionId: incomingSessionId } = req.body as {
    message?: string;
    sessionId?: string;
  };

  if (!message) {
    res.status(400).json({ error: "Le champ 'message' est requis." });
    return;
  }

  const sessionId = incomingSessionId || crypto.randomUUID();
  const history = phpSessions.get(sessionId) ?? [];

  try {
    const result = await runPhpAgent(message, history);
    phpSessions.set(sessionId, result.history);
    res.json({ sessionId, response: result.response });
  } catch (err: any) {
    console.error("Erreur runPhpAgent :", err.message);
    res.status(500).json({ error: "Erreur interne de l'agent PHP." });
  }
});

// ===== STARTUP =====

login()
  .then(async () => {
    const platforms = await getPlatforms();
    const genres = await getGenres();
    setContext(platforms, genres);

    console.log(`${platforms.length} plateformes et ${genres.length} genres chargés.`);

    app.listen(3001, () => {
      console.log("Serveur démarré sur le port 3001");
      console.log("  - Game agent : POST /chat");
      console.log("  - PHP agent  : POST /php/init + POST /php/chat");
    });
  })
  .catch((err: any) => {
    console.error("Erreur de connexion à l'API :", err.message);
    process.exit(1);
  });
