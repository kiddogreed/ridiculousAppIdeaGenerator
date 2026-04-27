# Reddit Auto Post Generator — /r/ridiculousAppIdeas

Automated daily post generator for [/r/ridiculousAppIdeas](https://www.reddit.com/r/ridiculousAppIdeas) using **n8n** (Docker), **GPT-4.1** (GitHub Models / Copilot free), and the **Reddit API** via Devvit credentials.

---

## How It Works

```
Every day at 10:00 AM UTC:
  1. n8n schedule trigger fires
  2. GPT-4.1 generates a ridiculous app idea (title + body)
  3. n8n authenticates with Reddit via OAuth2
  4. Post is submitted to /r/ridiculousAppIdeas automatically
```

---

## Project Structure

```
RedDtpostGenerator/
├── docker-compose.yml              # Runs n8n locally in Docker
├── .env.example                    # Template for your credentials
├── .gitignore                      # Excludes .env and sensitive files
├── SETUP.md                        # Full step-by-step setup guide
├── workflows/
│   └── reddit-post-generator.json  # Importable n8n workflow
├── prompts/
│   └── copilot-post-prompt.txt     # The AI prompt used for post generation
└── scripts/
    └── get-reddit-token.bat        # Helper to obtain Reddit OAuth refresh token
```

---

## Quick Start

1. **Get credentials** — GitHub token (GPT-4.1) + Reddit app credentials  
   → See [SETUP.md](SETUP.md) for step-by-step instructions

2. **Configure your environment:**
   ```bat
   copy .env.example .env
   :: Fill in your values in .env
   ```

3. **Start n8n:**
   ```bat
   docker compose up -d
   ```

4. **Open n8n at** [http://localhost:5678](http://localhost:5678) and import:  
   `workflows/reddit-post-generator.json`

5. **Test the workflow manually**, then **toggle it Active** for daily automation.

---

## Requirements

| Tool | Purpose |
|------|---------|
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | Runs n8n locally |
| GitHub Account (free) | Access to GPT-4.1 via GitHub Models API |
| Reddit / Devvit Account | Posts to /r/ridiculousAppIdeas |

---

## n8n Workflow Nodes

| # | Node | Description |
|---|------|-------------|
| 1 | Daily Trigger | Cron: `0 10 * * *` (10 AM UTC) |
| 2 | Call GPT-4.1 | GitHub Models API → generates post JSON |
| 3 | Extract Post Content | Parses AI response → title + body |
| 4 | Build Reddit Auth Header | Creates Basic Auth from client credentials |
| 5 | Get Reddit Access Token | Exchanges refresh token for access token |
| 6 | Validate Token + Prepare Post | Error checks + data merging |
| 7 | Submit Post to Reddit | Posts to /r/ridiculousAppIdeas via Reddit API |
| 8 | Confirm Success | Logs post URL and validates result |

---

## Security

- All credentials are stored in `.env` (never committed — see `.gitignore`)
- n8n web UI is protected by basic auth
- Reddit credentials flow through Docker environment variables only

---

## Full Setup Guide

See [SETUP.md](SETUP.md) for complete step-by-step instructions including:
- Getting your GitHub token
- Creating a Reddit app
- Getting your OAuth refresh token
- Importing and testing the workflow
- Troubleshooting common issues
