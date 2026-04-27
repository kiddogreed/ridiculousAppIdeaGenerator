# Setup Guide — Reddit Auto Post Generator

This guide walks you through the complete setup from zero to a running, daily-posting bot on `/r/ridiculousAppIdeas`.

---

## Can't Get Reddit Credentials Yet? → Use Dry Run Mode

If Reddit is blocking app creation, **start with the dry run workflow** — it only needs a GitHub token.

**What it does:** Generates a post with GPT-4.1 every day and saves it to `output/posts.json` on your machine instead of posting to Reddit. No Reddit credentials needed at all.

**Quick start for dry run:**
1. Complete Step 1 (GitHub token) and Step 4 (fill in `.env`) — only `GITHUB_TOKEN` is required
2. Start Docker: `docker compose up -d`
3. Import `workflows/reddit-post-generator-dryrun.json` into n8n
4. Run it — generated posts appear in `output/posts.json`

When you eventually get Reddit credentials, import the live workflow (`reddit-post-generator.json`) and activate it.

---

## Prerequisites

- [Docker Desktop for Windows](https://www.docker.com/products/docker-desktop/) installed and running
- A Reddit account that owns or moderates `/r/ridiculousAppIdeas`
- A [Devvit](https://developers.reddit.com/) account (same Reddit account is fine)
- A [GitHub](https://github.com) account (for free GPT-4.1 access via GitHub Models)

---

## Step 1 — Get Your GitHub Token (for GPT-4.1)

1. Go to [https://github.com/settings/tokens](https://github.com/settings/tokens)
2. Click **Generate new token (classic)**
3. Name it: `n8n-reddit-bot`
4. **No scopes required** — leave all checkboxes unchecked
5. Click **Generate token**
6. Copy the token (starts with `ghp_`)  — you will need this in Step 4

> The GitHub Models API gives you free access to GPT-4.1 with your GitHub account.
> Endpoint: `https://models.inference.ai.azure.com/chat/completions`

---

## Step 2 — Create a Reddit App for API Access

1. Log in to Reddit with the account that owns `/r/ridiculousAppIdeas`
2. Go to [https://www.reddit.com/prefs/apps](https://www.reddit.com/prefs/apps)
3. Click **"Create App"** at the bottom
4. Fill in:
   - **Name**: `RedditAutoPostBot`
   - **App type**: `script` ← important!
   - **Description**: (optional)
   - **Redirect URI**: `http://localhost:8080`
5. Click **Create App**
6. Note down:
   - **Client ID**: the string shown under your app name (e.g. `abc123xyz`)
   - **Client Secret**: the longer string next to "secret"

---

## Step 3 — Get Your Reddit Refresh Token

Run the helper script to get your OAuth2 refresh token:

```bat
scripts\get-reddit-token.bat
```

Follow the on-screen instructions:
1. A browser URL will be printed — open it and click **Allow**
2. Copy the `code=` value from the redirect URL
3. Paste it back into the script
4. The script will print your `REDDIT_REFRESH_TOKEN`

> The refresh token does not expire (unless you revoke it), so you only need to do this once.

---

## Step 4 — Configure Your Environment Variables

1. Copy `.env.example` to `.env`:

```bat
copy .env.example .env
```

2. Open `.env` in a text editor and fill in all values:

```env
GITHUB_TOKEN=ghp_your_token_here
REDDIT_CLIENT_ID=your_client_id
REDDIT_CLIENT_SECRET=your_client_secret
REDDIT_REFRESH_TOKEN=your_refresh_token
REDDIT_USERNAME=your_reddit_username
SUBREDDIT=ridiculousAppIdeas
N8N_PASSWORD=choose_a_strong_password
```

---

## Step 5 — Start n8n with Docker

In the project folder, run:

```bat
docker compose up -d
```

n8n will start at: [http://localhost:5678](http://localhost:5678)

Log in with:
- **Username**: `admin` (or what you set in `N8N_USER`)
- **Password**: what you set in `N8N_PASSWORD`

To check logs:
```bat
docker compose logs -f n8n
```

To stop:
```bat
docker compose down
```

---

## Step 6 — Import the Workflow into n8n

1. Open [http://localhost:5678](http://localhost:5678) in your browser
2. Go to **Workflows** → click **Import**
3. Choose the file: `workflows/reddit-post-generator.json`
4. The workflow will appear with all 8 nodes

---

## Step 7 — Test the Workflow

Before activating for daily runs, test it manually:

1. Open the workflow
2. Click **Execute Workflow** (top right)
3. Watch each node run in sequence
4. Check the last node ("Confirm Success") for the post URL
5. Visit [https://www.reddit.com/r/ridiculousAppIdeas](https://www.reddit.com/r/ridiculousAppIdeas) to see your post

If any node fails, click on it to see the error details.

---

## Step 8 — Activate for Daily Posting

Once the test succeeds:

1. Toggle the **Active** switch at the top of the workflow editor to **ON**
2. The workflow will now run automatically every day at **10:00 AM UTC**

To change the schedule:
- Click the **"Daily Trigger 10AM UTC"** node
- Edit the cron expression (e.g., `0 15 * * *` = 3:00 PM UTC)

---

## Workflow Architecture

```
[Daily Trigger]
      │
      ▼
[Call GPT-4.1 via GitHub Models API]
      │
      ▼
[Extract Post Title and Body (Code)]
      │
      ▼
[Build Reddit Auth Header (Code)]
      │
      ▼
[Get Reddit Access Token (HTTP Request)]
      │
      ▼
[Validate Token + Prepare Post (Code)]
      │
      ▼
[Submit Post to Reddit (HTTP Request)]
      │
      ▼
[Confirm Success (Code)]
```

---

## Troubleshooting

### n8n won't start
- Make sure Docker Desktop is running
- Check for port conflicts: `netstat -ano | findstr :5678`
- Check logs: `docker compose logs n8n`

### "Missing GITHUB_TOKEN" error
- Make sure your `.env` file has the token and Docker was restarted after editing it
- Restart: `docker compose down && docker compose up -d`

### Reddit authentication fails (401 Unauthorized)
- Your refresh token may be wrong or revoked — re-run `scripts\get-reddit-token.bat`
- Make sure your Reddit app type is **script**
- Verify `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` are correct

### Reddit post fails (403 Forbidden)
- Your account must be a moderator or approved member of `/r/ridiculousAppIdeas`
- Check that `SUBREDDIT` in `.env` is spelled exactly as `ridiculousAppIdeas`

### Reddit post fails (RATELIMIT error)
- Reddit limits posts per 10 minutes. The workflow posts once per day, so this should not happen under normal use.

### GPT-4.1 API returns an error
- Verify your `GITHUB_TOKEN` is valid and not expired
- The GitHub Models API has a free tier rate limit — check [https://github.com/marketplace/models](https://github.com/marketplace/models) for limits

### Workflow runs but posts don't appear on Reddit
- Check if your subreddit has any posting restrictions (e.g., requires approval)
- Look at the "Submit Post to Reddit" node output for the full Reddit API response

---

## Changing the Post Schedule

Edit the cron expression in the **"Daily Trigger 10AM UTC"** node:

| Cron Expression | Meaning                    |
|-----------------|----------------------------|
| `0 10 * * *`    | Every day at 10:00 AM UTC  |
| `0 8 * * *`     | Every day at 8:00 AM UTC   |
| `0 18 * * *`    | Every day at 6:00 PM UTC   |
| `0 12 * * 1-5`  | Weekdays only at noon UTC  |
| `0 10,22 * * *` | Twice daily (10am + 10pm)  |

---

## Updating the AI Prompt

The prompt used for GPT-4.1 is embedded in the **"Call GPT-4.1 via GitHub Models"** HTTP Request node body.  
You can also find the full prompt in `prompts/copilot-post-prompt.txt` for reference.

To edit the prompt:
1. Open the workflow in n8n
2. Click the **"Call GPT-4.1 via GitHub Models"** node
3. Edit the `body` expression — specifically the `content` field of the system or user message

---

## Security Notes

- Never commit your `.env` file — it is listed in `.gitignore`
- The n8n web UI is protected by basic auth (set in `.env`)
- Reddit credentials are passed securely as Docker environment variables
- Only run this on a trusted local machine or a private server
