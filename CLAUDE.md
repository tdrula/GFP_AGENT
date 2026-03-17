# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

GFP Agent is a TypeScript AI agent that recommends age-appropriate video games to parents. It uses a local LLM (Ollama with qwen2.5:14b) via a ReAct loop (Reason → Act → Observe) to process natural language queries and return game recommendations filtered by PEGI ratings, platforms, genres, and more.

## Commands

### Development
- `npm run dev` — Run CLI interactive mode (src/main.ts via tsx)
- `make dev` — Start Docker container with build (server mode, port 3001)
- `make up` / `make down` — Start/stop Docker services
- `make logs` — Follow container logs
- `make restart` — Restart services

### Prerequisites
- **Ollama** must be running locally (default: http://localhost:11434) with `qwen2.5:14b` model pulled
- **Symfony backend** must be running (default: http://localhost:8888/api) for game data

### Environment Variables
- `OLLAMA_URL` — Ollama endpoint (default: http://localhost:11434)
- `API_BASE` — Symfony backend URL (default: http://localhost:8888/api)

## Architecture

### Two Entry Points
- **CLI mode** (`src/main.ts`) — Interactive terminal chat via readline
- **Server mode** (`src/server.ts`) — Express HTTP API on port 3001 with `POST /chat` and `GET /health`

### Core Data Flow
```
User → server.ts (Express, session management via in-memory Map)
     → agent.ts (ReAct loop, max 10 iterations)
     → llm.ts (Ollama /api/chat)
     → LLM decides tool usage
     → tools/ (searchGames, getGame)
     → api.ts (Symfony backend with JWT auto-refresh via Axios interceptors)
```

### Key Modules
- **agent.ts** — ReAct loop orchestration, dynamic system prompt (injects current date, platforms, genres at runtime), tool registry mapping tool names to handler functions
- **llm.ts** — Ollama communication layer, sends messages + tool definitions
- **api.ts** — Symfony backend client with JWT auth (Lexik), auto-reconnects on 401 via Axios response interceptors
- **tools/searchGames.ts** — Searches games with filters (platform, genre, PEGI, Metacritic, dates, status); returns up to 25 results
- **tools/getGame.ts** — Fetches full game details by ID

### Tool Pattern
Each tool has a **definition** (name, description, JSON Schema parameters — sent to LLM) and an **implementation** (executes API calls, returns JSON string). The agent dispatches tool calls from the LLM response to the matching implementation.

### Message Types
`system` (instructions) → `user` (queries) → `assistant` (LLM responses, may contain tool_calls) → `tool` (execution results fed back to LLM)

## No Tests
There is currently no test suite configured. The `test` script in package.json is a placeholder.
