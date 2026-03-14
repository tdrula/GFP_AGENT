# Contexte du projet Agent IA — Game Release Tracker

## Le projet global

On a 3 projets liés :

1. **Backend** (`/Users/sundrake/Documents/Symfony`)
   - Symfony 7.4 + API Platform 4.2 + PostgreSQL 16
   - Architecture DDD (Domain / Application / Infrastructure)
   - API REST avec JWT (Lexik)
   - Endpoints : `/api/games`, `/api/platforms`, `/api/genres`, `/api/plannings`, `/api/users`
   - Synchronise des données depuis IGDB, Steam, RAWG et PEGI (scraping)
   - Filtres avancés sur les jeux : PEGI, plateforme, genre, Metacritic, date, statut

2. **Frontend** (`/Users/sundrake/WebstormProjects/Front`)
   - React Native + Expo 54, TypeScript strict
   - Expo Router (file-based routing)
   - Dark theme gaming (violet/cyan)
   - Pages : login, register, home (carousel PEGI), liste de jeux avec filtres, détail jeu, profil
   - Auth JWT stocké via expo-secure-store (mobile) / localStorage (web)

3. **Agent IA** (`/Users/sundrake/Documents/Agent`) ← CE PROJET
   - TypeScript + Node.js
   - Ollama en local avec le modèle qwen2.5:14b
   - Se branche sur l'API Symfony existante

## Ce qu'on veut faire avec l'agent

### Objectif principal
Un assistant IA conversationnel spécialisé dans les jeux vidéo, orienté contrôle parental.
Un parent parle en langage naturel, l'agent interroge l'API de jeux et fait des recommandations adaptées à l'âge de l'enfant.

### Exemple de conversation type
```
Parent : "Mon fils a 9 ans, il adore les jeux d'aventure, on a une Switch"
Agent  : (réfléchit → PEGI ≤ 12, genre adventure, plateforme nintendo-switch)
Agent  : (appelle searchGames avec ces filtres)
Agent  : "Voici 5 jeux d'aventure adaptés pour votre fils sur Switch : ..."
Parent : "Donne-moi plus d'infos sur le deuxième"
Agent  : (appelle getGame avec l'ID du jeu)
Agent  : "Zelda: Tears of the Kingdom est un jeu d'aventure PEGI 12..."
```

### Outils de l'agent (ce qu'il peut faire)
- **searchGames** — Chercher des jeux avec filtres (PEGI, plateforme, genre, titre, Metacritic, statut)
- **getGame** — Récupérer le détail complet d'un jeu par son ID

### Évolutions prévues (plus tard)
- **createPlanning** — Créer un planning pour un utilisateur (POST /api/plannings)
- Intégration dans le front React Native (écran chat)
- Speech-to-text (le parent parle au micro)
- Possibilité de remplacer Ollama par une API cloud (Claude, OpenAI) en changeant juste l'URL

## Stack technique de l'agent
- **Langage** : TypeScript
- **Runtime** : Node.js avec tsx (exécution directe du TS)
- **LLM** : Ollama local → qwen2.5:14b (14 milliards de paramètres)
- **HTTP** : Axios pour appeler Ollama et l'API Symfony
- **Pattern** : ReAct (Reason + Act) — boucle réfléchir/agir/observer

## Approche pédagogique
Le développeur code tout à la main (pas de framework type LangChain) pour comprendre le mécanisme de A à Z. Le guide step by step est dans GUIDE.md.
