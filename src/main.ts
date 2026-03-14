import * as readline from "readline";
import { runAgent } from "./agent.js";
import type { Message } from "./llm.js";
import { login, getPlatforms, getGenres } from "./api.js";
import { setContext } from "./agent.js";
import * as process from "node:process";

// ===== INTERFACE TERMINAL =====

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

console.log("Bienvenue ! Pose-moi une question sur les jeux vidéo. (quit pour quitter)");

let history: Message[] = [];

function askQuestion() {
    rl.question("Toi > " , async (input: string) => {
        if (input === "quit" || input === "exit") {
            rl.close();
            return;
        }

        const result = await runAgent(input, history);
        history = result.history;
        console.log(`Agent > ${result.response}`);

        askQuestion();
    });
}

// Se connecter à l'API et charger les données de référence avant de démarrer
login().then(async () => {
    const platforms = await getPlatforms();
    const genres = await getGenres();
    setContext(platforms, genres);

    console.log(`${platforms.length} plateformes et ${genres.length} genres chargés.`);
    askQuestion();
}).catch((err: any) => {
    console.error("Erreur de connexion à l'API :", err.message);
    process.exit(1);
});

