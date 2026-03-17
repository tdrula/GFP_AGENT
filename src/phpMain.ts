import * as readline from "readline";
import * as path from "node:path";
import * as fs from "node:fs";
import * as process from "node:process";
import { runPhpAgent, initPhpAgent } from "./phpAgent.js";
import { getModelName } from "./phpLlm.js";
import { getEmbedModelName } from "./rag/embeddings.js";
import { indexProject, setProjectRoot as setVectorStoreRoot } from "./rag/vectorStore.js";
import type { Message } from "./llm.js";

// ===== INTERFACE TERMINAL =====

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

let history: Message[] = [];

function askQuestion(): void {
  rl.question("\n🧑 Toi > ", async (input: string) => {
    const trimmed = input.trim();

    if (trimmed === "quit" || trimmed === "exit") {
      console.log("À bientôt !");
      rl.close();
      return;
    }

    if (trimmed === "reset") {
      history = [];
      console.log("🔄 Historique de conversation réinitialisé.");
      askQuestion();
      return;
    }

    if (trimmed === "refresh") {
      history = [];
      console.log("🔄 Relance de l'analyse du projet...");
      const result = await runPhpAgent("Analyse la structure du projet avec forceRefresh: true", history);
      history = result.history;
      console.log(`\n🤖 Agent > ${result.response}`);
      askQuestion();
      return;
    }

    if (trimmed === "index") {
      console.log("📊 Indexation des embeddings en cours...");
      try {
        const result = await indexProject(true);
        console.log(`✅ Index : ${result.totalFiles} fichiers, ${result.totalChunks} chunks`);
        console.log(`   ${result.newlyIndexed} indexés, ${result.unchanged} inchangés, ${result.removed} supprimés`);
        if (result.errors.length > 0) {
          console.log(`   ⚠️  ${result.errors.length} erreur(s)`);
        }
      } catch (err: any) {
        console.error(`❌ Erreur d'indexation : ${err.message}`);
      }
      askQuestion();
      return;
    }

    if (!trimmed) {
      askQuestion();
      return;
    }

    try {
      const result = await runPhpAgent(trimmed, history);
      history = result.history;
      console.log(`\n🤖 Agent > ${result.response}`);
    } catch (err: any) {
      console.error(`\n❌ Erreur : ${err.message}`);
    }

    askQuestion();
  });
}

// ===== DÉMARRAGE =====

function main(): void {
  // Récupérer le chemin du projet depuis les arguments ou demander
  const projectArg = process.argv[2];

  if (projectArg) {
    startWithProject(projectArg);
  } else {
    rl.question("📁 Chemin du projet PHP à analyser : ", (inputPath: string) => {
      const trimmed = inputPath.trim();
      if (!trimmed) {
        console.error("❌ Chemin requis.");
        rl.close();
        return;
      }
      startWithProject(trimmed);
    });
  }
}

function startWithProject(inputPath: string): void {
  const projectPath = path.resolve(inputPath);

  if (!fs.existsSync(projectPath)) {
    console.error(`❌ Le chemin '${projectPath}' n'existe pas.`);
    rl.close();
    return;
  }

  if (!fs.statSync(projectPath).isDirectory()) {
    console.error(`❌ '${projectPath}' n'est pas un dossier.`);
    rl.close();
    return;
  }

  console.log("╔══════════════════════════════════════════════════╗");
  console.log("║        🔍 PHP Code Review Agent                 ║");
  console.log("╚══════════════════════════════════════════════════╝");
  console.log(`📁 Projet : ${projectPath}`);
  console.log(`🤖 Modèle LLM : ${getModelName()}`);
  console.log(`🧮 Modèle Embeddings : ${getEmbedModelName()}`);

  const { hasCachedContext } = initPhpAgent(projectPath);
  setVectorStoreRoot(projectPath);

  if (hasCachedContext) {
    console.log("📦 Contexte du projet chargé depuis le cache.");
    console.log("\nCommandes : 'reset' | 'refresh' | 'index' (embeddings) | 'quit'");
    console.log("Pose ta question sur le code !\n");
    askQuestion();
  } else {
    console.log("🆕 Première analyse du projet en cours...\n");

    runPhpAgent(
      "Analyse la structure complète du projet pour comprendre son architecture, ses conventions et ses patterns. Donne-moi un résumé.",
      history,
    )
      .then((result) => {
        history = result.history;
        console.log(`\n🤖 Agent > ${result.response}`);
        console.log("\nCommandes : 'reset' | 'refresh' | 'index' (embeddings) | 'quit'");
        askQuestion();
      })
      .catch((err: any) => {
        console.error(`❌ Erreur lors de l'analyse initiale : ${err.message}`);
        console.log("Tu peux quand même poser des questions, l'agent explorera au fur et à mesure.");
        askQuestion();
      });
  }
}

main();
