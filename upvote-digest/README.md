# Hacker News Upvote Digest

Reads and summarizes the stories you upvoted on Hacker News. Try it at [upvote-digest.multifactor.com](https://upvote-digest.multifactor.com).

Hacker News shows the same front page to everybody, so this demo reads something only your account can see: the stories you upvoted. You share your Hacker News account with it through the Multifactor window, at Read only, for one hour. Its agent opens your upvoted stories in a browser, reads them, and counts. You watch it work, live, and you can watch its replay after.

## How it works

One Cloudflare Worker serves the page, the server's routes, and the agent.

1. **The button** (`page/main.ts`). Connect with Multifactor opens the Multifactor window with the SDK's `openPortal`, from the click, so no browser blocks it.
2. **The portal** (`worker/portal.ts`). The page asks the server for a portal: Hacker News, `read_only`, ending in one hour. The SDK makes the portal's two halves from the app's secret; the page hands the window its half.
3. **The share** (`worker/run.ts`). When the window says the person shared, the server asks the API whether they did (`portals.get`), and takes the new account's id. When you ask again within the hour, the demo runs again on the same account.
4. **The session and the agent** (`worker/run.ts`, `worker/agent.ts`). The server starts one session (`sessions.start`), and the agent's browser enters it with `session.attach(page)`, which sets the session's cookie. The agent's browser is [Cloudflare Browser Rendering](https://developers.cloudflare.com/browser-rendering/), driven with Playwright. It opens your upvoted stories, reads them (`worker/reader.ts`), counts (`worker/digest.ts`), and ends the session.
5. **The live view** (`page/main.ts`). The page shows the session with the SDK's `mountViewer`, which asks the server for a viewer token (`sessions.viewerTokens.create`) just before it needs one. Once the session ends, it offers the replay.
6. **The page asks where the run is** once a second (`GET /api/runs/:id`): the agent's steps, then the result.

The result is plain counting. No model reads your stories or writes the digest.

## Its guards

- It only reads, and asks for the least access Hacker News has, for one hour. Sharing ends by itself; you can stop it sooner in Multifactor.
- There is no cap on runs. A [Turnstile](https://developers.cloudflare.com/turnstile/) check comes before each run after a browser's third in a day, and once one network address has started 10 in a day.
- When the app's plan runs out of accounts, bandwidth, or sessions, the page says the demo is busy.
- What the agent read is kept only for the page that started the run, until the share ends, and is never logged.
- The API key is a Worker secret, sent only in the API's header: never in an address, a log, or an error.

## Run it yourself

You need a Multifactor app with an API key ([the docs](https://multifactor.com/docs)) and a Cloudflare account with Browser Rendering. A new app's window opens from `localhost` until you add a site.

`wrangler.jsonc` is ours: its account ids, its routes, and its two Secrets Store entries. Put your own account in it, and for a local run replace `secrets_store_secrets` with a `.dev.vars` file (never committed) that holds `MULTIFACTOR_API_KEY=mf_…`.

```bash
npm install
npm run dev
```

Then open `http://localhost:9760`.
