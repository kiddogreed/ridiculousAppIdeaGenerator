# How This App Is Built — Full Architecture & Replication Guide

> A complete breakdown of every component, how they connect, and how to replicate the entire system — including a full TypeScript version.

---

## Table of Contents

1. [What This App Does](#what-this-app-does)
2. [Architecture Overview](#architecture-overview)
3. [Component Breakdown](#component-breakdown)
   - [Docker Compose Orchestration](#1-docker-compose-orchestration)
   - [n8n Workflow Automation](#2-n8n-workflow-automation)
   - [GPT-4.1 via GitHub Models API](#3-gpt-41-via-github-models-api)
   - [Reddit Browser Poster (Playwright)](#4-reddit-browser-poster-playwright)
   - [Environment Variables](#5-environment-variables)
4. [Data Flow — Step by Step](#data-flow--step-by-step)
5. [File Structure](#file-structure)
6. [Key Design Decisions & Problems Solved](#key-design-decisions--problems-solved)
7. [Replicating in TypeScript](#replicating-in-typescript)
   - [Why TypeScript Works Better Here](#why-typescript-works-better-here)
   - [TypeScript Architecture Plan](#typescript-architecture-plan)
   - [TypeScript Implementation](#typescript-implementation)
     - [Project Setup](#project-setup)
     - [Types](#types)
     - [GPT Content Generator](#gpt-content-generator)
     - [Reddit Browser Poster](#reddit-browser-poster)
     - [Scheduler (Replacing n8n)](#scheduler-replacing-n8n)
     - [Main Entry Point](#main-entry-point)
     - [Dockerfile for TypeScript Version](#dockerfile-for-typescript-version)
     - [docker-compose.yml for TypeScript Version](#docker-composeyml-for-typescript-version)

---

## What This App Does

Every day at 10:00 AM UTC, the system automatically:

1. **Generates** a creative, funny Reddit post using GPT-4.1 AI
2. **Posts** it to `/r/ridiculousAppIdeas` on Reddit
3. Does this **without requiring a Reddit API app** — logs in as a real user via browser automation

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                        Docker Host                          │
│                                                             │
│   ┌──────────────────────┐    ┌─────────────────────────┐  │
│   │     n8n container    │    │  reddit-poster container │  │
│   │   (port 5678)        │───▶│      (port 3001)         │  │
│   │                      │    │                          │  │
│   │  Daily Trigger       │    │  Express HTTP server     │  │
│   │       ↓              │    │  Playwright (Chromium)   │  │
│   │  GPT-4.1 API Call    │    │  Logs into old.reddit.com│  │
│   │       ↓              │    │  Fills & submits form    │  │
│   │  Parse Response      │    └─────────────────────────┘  │
│   │       ↓              │                                  │
│   │  Call reddit-poster  │    ┌─────────────────────────┐  │
│   │       ↓              │    │   GitHub Models API      │  │
│   │  Confirm Success     │───▶│  (external, port 443)    │  │
│   └──────────────────────┘    │  GPT-4.1 free tier       │  │
│                                └─────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

**Two Docker containers talk to each other on the same Docker network.**
n8n handles scheduling and orchestration. The poster service handles the actual browser automation.

---

## Component Breakdown

### 1. Docker Compose Orchestration

**File:** `docker-compose.yml`

Docker Compose starts two services:

| Service | Image | Port | Purpose |
|---------|-------|------|---------|
| `reddit-poster` | Built from `./poster` | 3001 | Playwright browser automation |
| `n8n` | `n8nio/n8n:latest` | 5678 | Workflow scheduler + orchestrator |

Key configuration decisions:

```yaml
shm_size: '1gb'   # Chromium needs shared memory — without this it crashes
depends_on:       # n8n waits for reddit-poster to start first
  - reddit-poster

# These two env vars unlock n8n features that are OFF by default:
N8N_BLOCK_ENV_ACCESS_IN_NODE=false    # lets Code nodes read $env.GITHUB_TOKEN etc.
NODE_FUNCTION_ALLOW_BUILTIN=fs,path   # lets Code nodes use Node.js fs module
```

The n8n container mounts two volumes:
- `./workflows` → `/home/node/workflows` (read-only, workflow JSON files)
- `./output` → `/home/node/output` (writable, where generated posts are saved)

---

### 2. n8n Workflow Automation

**File:** `workflows/reddit-post-generator-browser.json`

n8n is a no-code/low-code workflow tool with a visual node editor. The workflow has 7 nodes connected in a linear pipeline:

```
[Daily Trigger] → [Build GPT Payload] → [Call GPT-4.1] → [Extract Post]
    → [Build Poster Request] → [Post to Reddit via Browser] → [Confirm Success]
```

**Node 1 — Daily Trigger (Schedule)**
- Type: `n8n-nodes-base.scheduleTrigger`
- Cron: `0 10 * * *` (every day at 10:00 AM UTC)
- Fires the pipeline once per day automatically

**Node 2 — Build GPT Payload (Code)**
- Type: `n8n-nodes-base.code` (JavaScript)
- Builds the JSON payload for the GitHub Models API
- Sets `response_format: { type: 'json_object' }` so GPT always returns valid JSON
- Sets `temperature: 0.95` for maximum creativity

**Node 3 — Call GPT-4.1 (HTTP Request)**
- Type: `n8n-nodes-base.httpRequest`
- POSTs to `https://models.inference.ai.azure.com/chat/completions`
- Uses `contentType: "raw"` — critical fix to avoid double-JSON-encoding
- Authorization header: `Bearer {{ $env.GITHUB_TOKEN }}`

**Node 4 — Extract Post Title and Body (Code)**
- Parses `response.choices[0].message.content` from GPT
- Handles JSON parse errors gracefully with a fallback title
- Trims title to 280 characters max

**Node 5 — Build Poster Request (Code)**
- Reads `REDDIT_USERNAME`, `REDDIT_PASSWORD`, `SUBREDDIT` from env vars
- Assembles the JSON body to send to the poster service
- Validates credentials exist before proceeding

**Node 6 — Post to Reddit via Browser (HTTP Request)**
- POSTs to `http://reddit-poster:3001/post` (internal Docker network)
- Sends: `{ title, body, subreddit, username, password }`
- The URL `reddit-poster` resolves via Docker's internal DNS

**Node 7 — Confirm Success (Code)**
- Checks `result.success` from the poster's response
- Throws an error (visible in n8n UI) if posting failed
- Logs the final Reddit post URL

---

### 3. GPT-4.1 via GitHub Models API

**API Endpoint:** `https://models.inference.ai.azure.com/chat/completions`

This is Microsoft's GitHub Models service — it gives free access to GPT-4.1 for GitHub Copilot subscribers. It uses the exact same OpenAI API format.

The prompt:

```
System: You are a creative and humorous writer for /r/ridiculousAppIdeas.
        Return ONLY a raw JSON object with "title" and "body" fields.

User:   Generate a brand new ridiculous app idea for today.
        Think: hyper-niche, absurdly over-engineered, solving problems nobody has.
```

The model returns structured JSON like:
```json
{
  "title": "SockMatch: The Tinder for Lost Socks",
  "body": "Have you ever stared at a pile of unmatched socks..."
}
```

**Authentication:** GitHub Personal Access Token (PAT) — no special scopes needed.

---

### 4. Reddit Browser Poster (Playwright)

**Files:** `poster/server.js`, `poster/Dockerfile`, `poster/package.json`

This is a Node.js Express server that uses **Playwright** (Microsoft's browser automation library) to control a real Chromium browser inside Docker.

**Why `old.reddit.com`?**
The old Reddit interface has stable, predictable CSS IDs (`#user_login`, `#passwd_login`, `#title`). The new Reddit UI uses dynamic class names that change frequently.

**The 4-step posting flow:**

```
Step 1: Navigate to https://old.reddit.com/login
        → Fill #user_login and #passwd_login
        → Click submit button
        → Wait for redirect
        → Verify login by checking #header-bottom-right .user a

Step 2: Navigate to https://old.reddit.com/r/{subreddit}/submit
        → Click the "Text" tab (for text posts, not link posts)

Step 3: Fill #title with the post title
        → Fill .usertext-edit textarea with the post body

Step 4: Click submit button
        → Wait for navigation to the posted thread
        → Return the final URL
```

**Chromium launch flags for Docker:**
```js
args: [
  '--no-sandbox',           // Required in Docker (no setuid available)
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage' // Uses /tmp instead of /dev/shm to avoid OOM crashes
]
```

**Docker base image:** `mcr.microsoft.com/playwright:v1.44.0-jammy`
This is Microsoft's official Playwright image — it includes all system dependencies that Chromium needs (fonts, libraries, etc.) pre-installed. You don't need to install them manually.

**HTTP API contract:**

```
POST /post
Body: { title, body, subreddit, username, password }

Success response:
{ success: true, post_url: "https://...", subreddit, title, posted_at }

Error response:
{ success: false, error: "Login failed — check credentials." }

GET /health → { status: "ok" }
```

---

### 5. Environment Variables

**File:** `.env` (copied from `.env.example`)

| Variable | Used By | Purpose |
|----------|---------|---------|
| `GITHUB_TOKEN` | n8n workflow | GitHub PAT for GPT-4.1 API access |
| `REDDIT_USERNAME` | n8n → poster | Reddit account username |
| `REDDIT_PASSWORD` | n8n → poster | Reddit account password |
| `SUBREDDIT` | n8n workflow | Target subreddit (default: `ridiculousAppIdeas`) |
| `N8N_USER` | n8n | Web UI login username |
| `N8N_PASSWORD` | n8n | Web UI login password |
| `TIMEZONE` | n8n | Timezone for the scheduler |

The `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` env var is what allows n8n Code nodes to call `$env.GITHUB_TOKEN`. Without it, n8n throws "access to env vars denied".

---

## Data Flow — Step by Step

```
10:00 AM UTC
     │
     ▼
[n8n Schedule Trigger fires]
     │
     ▼
[Build GPT Payload]
  payload = {
    model: "gpt-4.1",
    messages: [system_prompt, user_prompt],
    temperature: 0.95,
    response_format: { type: "json_object" }
  }
     │
     ▼ HTTP POST
[GitHub Models API]
  https://models.inference.ai.azure.com/chat/completions
  Authorization: Bearer ghp_...
     │
     ▼ Response
[Extract Post Title and Body]
  choices[0].message.content → JSON.parse()
  → { title: "...", body: "..." }
     │
     ▼
[Build Poster Request]
  requestBody = {
    title, body,
    subreddit: "ridiculousAppIdeas",
    username: $env.REDDIT_USERNAME,
    password: $env.REDDIT_PASSWORD
  }
     │
     ▼ HTTP POST (internal Docker network)
[reddit-poster container at port 3001]
  Playwright launches headless Chromium
  → old.reddit.com/login → fill + submit
  → old.reddit.com/r/ridiculousAppIdeas/submit → fill + submit
  → returns { success: true, post_url: "..." }
     │
     ▼
[Confirm Success]
  logs post URL, marks execution complete
```

---

## File Structure

```
RedDtpostGenerator/
│
├── docker-compose.yml          # Orchestrates both containers
├── .env                        # Your actual secrets (not in git)
├── .env.example                # Template — copy to .env
├── .gitignore
│
├── poster/                     # Reddit Browser Poster service
│   ├── Dockerfile              # Uses mcr.microsoft.com/playwright:v1.44.0-jammy
│   ├── package.json            # express + playwright dependencies
│   └── server.js               # Express API + Playwright automation
│
├── workflows/                  # n8n workflow definitions (JSON)
│   ├── reddit-post-generator-browser.json   # ← ACTIVE: uses browser poster
│   ├── reddit-post-generator-dryrun.json    # Saves to file, no Reddit posting
│   └── reddit-post-generator.json           # OAuth version (requires API app)
│
├── output/                     # Generated posts saved here
│   └── posts.json
│
├── prompts/
│   └── copilot-post-prompt.txt  # Documents the AI prompt
│
├── scripts/
│   └── get-reddit-token.bat    # Helper for Reddit OAuth (not needed for browser flow)
│
├── README.md
├── SETUP.md
└── replicate.md                # This file
```

---

## Key Design Decisions & Problems Solved

| Problem | Solution |
|---------|----------|
| Reddit won't allow creating an API app | Playwright browser automation on `old.reddit.com` — no API needed |
| n8n blocks `$env.VARIABLE` access | Added `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` to docker-compose |
| n8n HTTP node double-encodes JSON | Used `contentType: "raw"` + built payload string in Code node first |
| n8n blocks `fs` module | Added `NODE_FUNCTION_ALLOW_BUILTIN=fs,path` to docker-compose |
| Chromium crashes in Docker (OOM) | Added `--disable-dev-shm-usage` and `shm_size: '1gb'` |
| New Reddit UI has unstable CSS selectors | Used `old.reddit.com` which has stable IDs from 2008 |

---

---

## Replicating in TypeScript

### Why TypeScript Works Better Here

The current stack uses n8n for orchestration (drag-and-drop visual tool) + JavaScript inside n8n Code nodes. Replacing this with TypeScript gives you:

- **Full type safety** — catch errors at compile time, not at 10 AM when the post fails
- **Single codebase** — no switching between n8n UI and code files
- **Easier testing** — unit test each step independently with Jest/Vitest
- **Better error messages** — typed interfaces make debugging trivial
- **No n8n dependency** — one less Docker container, simpler deployment
- **Version control friendly** — all logic is in `.ts` files, not JSON workflow blobs

**The TypeScript version replaces n8n entirely.** It uses `node-cron` for scheduling and `axios` for HTTP calls. The `poster/server.js` stays as-is (already works), or you can rewrite it in TypeScript too.

---

### TypeScript Architecture Plan

```
typescript-version/
├── src/
│   ├── types.ts           # Shared interfaces
│   ├── generator.ts       # GPT-4.1 content generation
│   ├── poster.ts          # Calls the reddit-poster HTTP service
│   ├── scheduler.ts       # node-cron daily trigger
│   └── index.ts           # Entry point — wires everything together
├── poster/                # Same Playwright service (JavaScript, unchanged)
│   ├── Dockerfile
│   ├── package.json
│   └── server.js
├── package.json
├── tsconfig.json
├── Dockerfile
├── docker-compose.yml
└── .env
```

---

### TypeScript Implementation

#### Project Setup

**`package.json`**
```json
{
  "name": "reddit-post-generator-ts",
  "version": "1.0.0",
  "scripts": {
    "build": "tsc",
    "start": "node dist/index.js",
    "dev": "ts-node src/index.ts"
  },
  "dependencies": {
    "axios": "^1.7.2",
    "dotenv": "^16.4.5",
    "node-cron": "^3.0.3"
  },
  "devDependencies": {
    "@types/node": "^20.14.0",
    "@types/node-cron": "^3.0.11",
    "ts-node": "^10.9.2",
    "typescript": "^5.4.5"
  }
}
```

**`tsconfig.json`**
```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "lib": ["ES2020"],
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

---

#### Types

**`src/types.ts`**
```typescript
// The structured post object GPT-4.1 returns
export interface GeneratedPost {
  title: string;
  body: string;
  generated_at: string;
}

// The request body sent to the reddit-poster service
export interface PosterRequest {
  title: string;
  body: string;
  subreddit: string;
  username: string;
  password: string;
}

// The response from the reddit-poster service
export interface PosterResponse {
  success: boolean;
  post_url?: string;
  subreddit?: string;
  title?: string;
  posted_at?: string;
  error?: string;
}

// The raw response shape from GitHub Models / OpenAI API
export interface GPTResponse {
  choices: Array<{
    message: {
      content: string;
    };
  }>;
}
```

---

#### GPT Content Generator

**`src/generator.ts`**
```typescript
import axios from 'axios';
import { GeneratedPost, GPTResponse } from './types';

const GITHUB_MODELS_URL = 'https://models.inference.ai.azure.com/chat/completions';

const SYSTEM_PROMPT = `You are a creative and humorous writer for the Reddit community /r/ridiculousAppIdeas.
Your job is to come up with one new ridiculous app idea per day.
Return ONLY a valid raw JSON object with exactly two string fields:
- "title" (max 280 characters, a funny catchy Reddit post title)
- "body" (3-4 paragraphs: a funny description, absurd use cases, fake reviews, and a joke monetization plan)
Do not use markdown code blocks in your response. Return only the raw JSON.`;

const USER_PROMPT = `Generate a brand new ridiculous app idea for today.
The app should be technically possible to build but completely unnecessary.
Think: hyper-niche, absurdly over-engineered, or solving a problem nobody has.
Be creative, funny, and specific with made-up details.`;

export async function generatePost(githubToken: string): Promise<GeneratedPost> {
  const payload = {
    model: 'gpt-4.1',
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: USER_PROMPT },
    ],
    temperature: 0.95,
    max_tokens: 1000,
    response_format: { type: 'json_object' },
  };

  const response = await axios.post<GPTResponse>(GITHUB_MODELS_URL, payload, {
    headers: {
      Authorization: `Bearer ${githubToken}`,
      'Content-Type': 'application/json',
    },
    timeout: 30000,
  });

  const rawContent = response.data.choices[0]?.message?.content;
  if (!rawContent) {
    throw new Error('GPT-4.1 returned no content');
  }

  let parsed: { title?: string; body?: string };
  try {
    parsed = JSON.parse(rawContent);
  } catch {
    // Fallback: use raw content as the body
    parsed = { title: 'Ridiculous App Idea of the Day', body: rawContent };
  }

  return {
    title: String(parsed.title ?? 'Ridiculous App Idea of the Day').substring(0, 280),
    body: String(parsed.body ?? 'No description generated.'),
    generated_at: new Date().toISOString(),
  };
}
```

---

#### Reddit Browser Poster

**`src/poster.ts`**
```typescript
import axios from 'axios';
import { GeneratedPost, PosterRequest, PosterResponse } from './types';

export async function postToReddit(
  post: GeneratedPost,
  posterUrl: string,
  subreddit: string,
  username: string,
  password: string
): Promise<PosterResponse> {
  if (!username || !password) {
    throw new Error('REDDIT_USERNAME and REDDIT_PASSWORD must be set');
  }

  const requestBody: PosterRequest = {
    title: post.title,
    body: post.body,
    subreddit,
    username,
    password,
  };

  const response = await axios.post<PosterResponse>(
    `${posterUrl}/post`,
    requestBody,
    {
      headers: { 'Content-Type': 'application/json' },
      timeout: 120000, // 2 min — browser automation can be slow
    }
  );

  if (!response.data.success) {
    throw new Error(`Poster service failed: ${response.data.error}`);
  }

  return response.data;
}
```

---

#### Scheduler (Replacing n8n)

**`src/scheduler.ts`**
```typescript
import cron from 'node-cron';
import { generatePost } from './generator';
import { postToReddit } from './poster';

interface Config {
  githubToken: string;
  redditUsername: string;
  redditPassword: string;
  subreddit: string;
  posterUrl: string;
  cronExpression: string; // e.g. "0 10 * * *" = 10:00 AM UTC daily
}

export function startScheduler(config: Config): void {
  console.log(`Scheduler starting. Cron: "${config.cronExpression}"`);
  console.log(`Will post to r/${config.subreddit} daily.`);

  cron.schedule(config.cronExpression, async () => {
    console.log(`\n[${new Date().toISOString()}] Daily trigger fired.`);

    try {
      // Step 1: Generate post content with GPT-4.1
      console.log('Generating post with GPT-4.1...');
      const post = await generatePost(config.githubToken);
      console.log(`Generated title: ${post.title}`);

      // Step 2: Post to Reddit via browser automation
      console.log('Posting to Reddit via browser...');
      const result = await postToReddit(
        post,
        config.posterUrl,
        config.subreddit,
        config.redditUsername,
        config.redditPassword
      );

      console.log('=== POST PUBLISHED ===');
      console.log('URL:', result.post_url);
      console.log('Posted at:', result.posted_at);

    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('ERROR during daily post:', message);
      // In production you could add email/Slack notification here
    }
  }, {
    timezone: 'UTC',
  });
}
```

---

#### Main Entry Point

**`src/index.ts`**
```typescript
import 'dotenv/config';
import { startScheduler } from './scheduler';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

async function main(): Promise<void> {
  console.log('Reddit Post Generator (TypeScript) starting...');

  const config = {
    githubToken: requireEnv('GITHUB_TOKEN'),
    redditUsername: requireEnv('REDDIT_USERNAME'),
    redditPassword: requireEnv('REDDIT_PASSWORD'),
    subreddit: process.env.SUBREDDIT ?? 'ridiculousAppIdeas',
    posterUrl: process.env.POSTER_URL ?? 'http://reddit-poster:3001',
    cronExpression: process.env.CRON_EXPRESSION ?? '0 10 * * *',
  };

  startScheduler(config);

  console.log('Scheduler active. Waiting for trigger...');
  console.log('Press Ctrl+C to stop.');

  // Keep the process alive
  process.on('SIGTERM', () => {
    console.log('Shutting down gracefully...');
    process.exit(0);
  });
}

main().catch((error) => {
  console.error('Fatal error:', error.message);
  process.exit(1);
});
```

---

#### Dockerfile for TypeScript Version

**`Dockerfile`** (for the TypeScript scheduler container)
```dockerfile
FROM node:20-alpine

WORKDIR /app

# Copy and install dependencies
COPY package.json tsconfig.json ./
RUN npm install

# Copy source and compile TypeScript
COPY src/ ./src/
RUN npm run build

# Run compiled output
CMD ["node", "dist/index.js"]
```

---

#### docker-compose.yml for TypeScript Version

```yaml
version: '3.8'

services:
  # Reddit Browser Poster (Playwright) — same as original, no changes needed
  reddit-poster:
    build: ./poster
    container_name: reddit-browser-poster
    restart: unless-stopped
    ports:
      - "3001:3001"
    environment:
      - PORT=3001
    shm_size: '1gb'

  # TypeScript scheduler — replaces n8n entirely
  scheduler:
    build: .
    container_name: reddit-scheduler-ts
    restart: unless-stopped
    depends_on:
      - reddit-poster
    environment:
      - GITHUB_TOKEN=${GITHUB_TOKEN}
      - REDDIT_USERNAME=${REDDIT_USERNAME}
      - REDDIT_PASSWORD=${REDDIT_PASSWORD}
      - SUBREDDIT=${SUBREDDIT:-ridiculousAppIdeas}
      - POSTER_URL=http://reddit-poster:3001
      - CRON_EXPRESSION=0 10 * * *   # 10:00 AM UTC daily
```

The `.env` file is identical to the original — same variables, same values.

---

### Comparing Both Approaches

| Feature | Current (n8n + JS) | TypeScript Version |
|---------|--------------------|--------------------|
| Scheduling | n8n visual trigger | `node-cron` |
| Orchestration | n8n workflow nodes | TypeScript functions |
| AI calls | n8n HTTP node | `axios` + typed interfaces |
| Debugging | n8n execution logs UI | Console logs + stack traces |
| Type safety | None (JS Code nodes) | Full TypeScript strict mode |
| Testing | Manual execution in n8n | Jest unit tests on each function |
| UI | n8n at localhost:5678 | None (terminal only) |
| Docker containers | 2 (n8n + poster) | 2 (scheduler + poster) |
| Complexity | Lower to start | More control long-term |
| Workflow versioning | JSON blobs in git | Native `.ts` files in git |

**Both approaches share the same `poster/` service.** The Playwright browser automation is language-agnostic — it just receives HTTP calls. You can mix and match.
