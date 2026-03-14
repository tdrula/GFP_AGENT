import axios from "axios";

// ===== CONFIG =====

const API_BASE = process.env.API_BASE || "http://localhost:8888/api";

// On crée une instance axios pré-configurée (comme le front fait)
const api = axios.create({
  baseURL: API_BASE,
  headers: {
    "Content-Type": "application/ld+json",
    "Accept": "application/json",
  },
});

// ===== AUTH =====

// Variable qui stocke le token en mémoire
let token: string | null = null;

/**
 * Se connecte à l'API et stocke le token JWT.
 * Appelé une seule fois au démarrage de l'agent.
 */
export async function login(): Promise<void> {
  const response = await axios.post(`${API_BASE}/login`, {
    email: "test@gmail.com",
    password: "Password1",
  });

  token = response.data.token;
  console.log("Connecté à l'API !");
}

// ===== DONNÉES DE RÉFÉRENCE =====

/**
 * Récupère la liste des plateformes depuis l'API.
 * Retourne un tableau de { name, slug } pour injecter dans le system prompt.
 */
export async function getPlatforms(): Promise<{ name: string; slug: string }[]> {
  const response = await api.get("/platforms");
  const data = response.data;
  // L'API retourne soit un tableau direct, soit un objet Hydra avec "hydra:member"
  const platforms = Array.isArray(data) ? data : (data["hydra:member"] ?? []);
  return platforms.map((p: any) => ({ name: p.name, slug: p.slug }));
}

/**
 * Récupère la liste des genres depuis l'API.
 * Retourne un tableau de { name, slug } pour injecter dans le system prompt.
 */
export async function getGenres(): Promise<{ name: string; slug: string }[]> {
  const response = await api.get("/genres");
  const data = response.data;
  const genres = Array.isArray(data) ? data : (data["hydra:member"] ?? []);
  return genres.map((g: any) => ({ name: g.name, slug: g.slug }));
}

// Intercepteur requête : ajoute automatiquement le token à chaque requête
api.interceptors.request.use((config) => {
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Intercepteur réponse : si 401 (token expiré), on se re-connecte et on rejoue la requête
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 401) {
      console.log("Token expiré, reconnexion...");
      await login();
      // Rejouer la requête originale avec le nouveau token
      error.config.headers.Authorization = `Bearer ${token}`;
      return api.request(error.config);
    }
    return Promise.reject(error);
  }
);

export default api;
