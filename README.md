# Angkey

Study vocabulary in a browser or install Angkey from the browser menu. It has separate sections for Vietnamese, Indonesian and Chinese. The practice deck starts with three words in each. It stays in this browser, separate from the private deck.

Choose **Connect** and enter the deck key to use the private deck on each device. Anyone with this key can read, change and delete cards. Disconnect on shared devices. The app caches a copy for reading offline. Private reviews and edits require a connection. Practice mode works offline after the first visit.

## Study

Choose a language at the top of the page. Study, Library and Add word then apply to that language. The number beside each language counts its due words and the new words left for today.

| Language | Front | Back |
| --- | --- | --- |
| Vietnamese | Vietnamese | English, chữ Hán or Nôm, example |
| Indonesian | Indonesian | English, example |
| Chinese | Hanzi | Pinyin, English, Hán Việt, example in Hanzi and pinyin |

Chữ Hán, Hán Việt and examples are optional. Pinyin is required, and a Chinese example needs both Hanzi and pinyin. The editor links to the Wiktionary page for the word.

Set **Settings → Show first** to English to recall the word from its meaning. Both directions use the same review schedule. Examples appear with the answer. They can also appear on the front when the word comes first, without the pinyin. For Chinese, the sound button appears with the answer because the sound gives away the pinyin. Available voices depend on the device.

Press Space to reveal the answer, then press Space again to choose Good. You can also use 1 for Again, 2 for Hard, 3 for Good or 4 for Easy. Choose Again if you forgot the word. Hard means you recalled it with effort. Press r to replay the pronunciation when audio is available. Select **Undo** or press z to step back through previous answers in the current session.

For two buttons, open **Settings → Review buttons** and select **Fail, Pass**. Press Space after revealing the answer for Pass, or use 1 for Fail (Again) and 2 for Pass (Good). Press 4 for Easy, which has no button in this mode. The setting stays on this device and keeps your existing review schedule.

The app follows the light or dark appearance of the device.

The scheduler uses [FSRS-6](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm#fsrs-6) with default parameters and a [90% recall target](https://docs.ankiweb.net/deck-options.html#desired-retention). Again schedules a retry in one minute. Hard during learning schedules six minutes. Longer intervals run from the review time in whole days. Each word keeps its own difficulty, stability, last review and due time. The app has no interval fuzz or personalized parameter fitting.

Each language shows up to 15 new words a day, after the due reviews. Change this in **Settings → New words per day**. The setting stays on this device. The count covers words started on any device and resets at local midnight. Due reviews have no limit.

To pause a word, select **Hide** beside it in the library. The card stays in the library and keeps its schedule. Select **Unhide** to bring it back. **Delete** removes the word and its review history after a confirmation. Both options are also in the word's editor.

## Local setup

Use Node 22.18 or newer, pnpm and Wrangler 4. Older Node versions cannot run the TypeScript files directly. Run `pnpm install`, then run the following once in a fresh checkout. Keep the generated credentials private and backed up. Do not regenerate them for an existing deployment.

```sh
mkdir -m 700 .private
(
  umask 077
  openssl rand -hex 32 > .private/key
  openssl rand -hex 32 > .private/agent
  printf 'DECK_KEY=%s\nAGENT_KEY=%s\n' "$(cat .private/key)" "$(cat .private/agent)" > .dev.vars
  node --input-type=module -e "import fs from 'node:fs'; import {parseEnv} from 'node:util'; fs.writeFileSync('.private/secrets.json',JSON.stringify(parseEnv(fs.readFileSync('.dev.vars','utf8'))))"
)
wrangler d1 migrations apply angkey-flashcards --local
wrangler dev --local --port 8791
```

Open http://127.0.0.1:8791 and use the key in `.private/key`. Run `pnpm test` for scheduling and card field checks, `pnpm typecheck` for types and `pnpm lint` for lint rules. With the local server running, `node integration.ts` checks MCP, access controls, duplicate handling and stale reviews.

### Source files

- `client/`: the app, plus the language and schedule rules that the Worker also uses.
- `service-worker/`: the offline cache.
- `worker/`: the API and the MCP server.

Wrangler runs `pnpm run build` before it starts or deploys. The build compiles `client/` and `service-worker/` into `public/*.js`. Git ignores those files, so edit the TypeScript instead. The compiler settings and lint rules come from [vibecoding-boilerplate](https://github.com/memexgarden/vibecoding-boilerplate).

## Cloudflare

Use the D1 binding in wrangler.jsonc for this project. For a separate deployment, create a new D1 database and replace the database ID. Check the signed-in account with `wrangler whoami` before applying the migrations and deploying. Apply the migrations first, because the Worker needs the new columns. The second migration deletes the old example translations.

```sh
wrangler d1 migrations apply angkey-flashcards --remote
wrangler deploy --secrets-file .private/secrets.json
```

The local and remote databases are separate. Deployment does not copy local words.

### Automatic deployment

Each push to `master` runs `.github/workflows/deploy.yml`. It runs lint, the type check and the tests, applies the remote migrations and deploys the Worker. If a step fails, the later steps do not run. The Worker keeps its existing `DECK_KEY` and `AGENT_KEY`, so do the first deployment by hand with the commands above.

The workflow needs two GitHub Actions secrets:

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token for this account with the **Workers Scripts: Edit** and **D1: Edit** permissions.
- `CLOUDFLARE_ACCOUNT_ID`: the account ID that `wrangler whoami` shows.

## Manage words through MCP

Use the Worker's `/mcp` URL with Streamable HTTP. Set the Authorization header to `Bearer ` followed by the key in `.private/agent`. Anyone with this key can read, change and delete cards through MCP. The key does not open the app or its API. Keep the deck key out of agent configuration.

For a local stdio client, run `node /absolute/path/to/mcp-stdio.ts`. This uses the local Worker on port 8791. To target a deployment, pass its full HTTPS MCP URL as the next argument. The adapter reads the agent key from the checkout.

| Tool | Use |
| --- | --- |
| `add_word` | Add a card |
| `list_words` | List or search cards by language, text and status, with their ids |
| `update_word` | Change some fields of a card, or hide it from reviews |
| `delete_word` | Delete a card and its review history |
| `review_word` | Record a recall grade from 1 (Again) to 4 (Easy) |

`list_words` returns up to 200 cards in one call. `update_word` keeps the fields that the call leaves out. A review or a deletion has no undo.

The `add_word` tool accepts this input.

```json
{
  "term": "bình minh",
  "meaning": "sunrise",
  "language": "vi",
  "chu_han": "平明",
  "example": "Chúng tôi thức dậy lúc bình minh."
}
```

The language is `vi`, `id` or `zh`. Each word needs an `example`. Vietnamese also accepts `chu_han`. Chinese requires `pinyin` and `example_pinyin`, and also accepts `han_viet`. The Worker rejects a field that does not belong to the language. Adding the same term, language and meaning twice leaves the existing card and schedule intact.
