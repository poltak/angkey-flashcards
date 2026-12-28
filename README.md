# Angkey

Study vocabulary in a browser or install Angkey from the browser menu. The practice deck starts with six Vietnamese words. It stays in this browser, separate from the private deck.

Choose **Connect** and enter the deck key to use the private deck on each device. Anyone with this key can read, change and delete cards. Disconnect on shared devices. The app caches a copy for reading offline. Private reviews and edits require a connection. Practice mode works offline after the first visit.

## Study

Add a word, meaning and language. The example and its translation are optional. Settings control which side appears first, when examples appear and whether the device reads the word aloud. Available voices depend on the device.

Press Space to reveal the answer. Use 1 for Again, 2 for Hard, 3 for Good or 4 for Easy. Choose Again if you forgot the word. Hard means you recalled it with effort.

For two buttons, open **Settings → Review buttons** and select **Fail, Pass**. Press 1 for Fail (Again) or 2 for Pass (Good). The setting stays on this device and keeps your existing review schedule.

The scheduler uses [FSRS-6](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm#fsrs-6) with default parameters and a [90% recall target](https://docs.ankiweb.net/deck-options.html#desired-retention). Again schedules a retry in one minute. Hard during learning schedules six minutes. Longer intervals run from the review time in whole days. Each word keeps its own difficulty, stability, last review and due time. The app has no daily limit, interval fuzz or personalized parameter fitting.

## Local setup

Use Node 22 or newer and Wrangler 4. Run the following once in a fresh checkout. Keep the generated credentials private and backed up. Do not regenerate them for an existing deployment.

```sh
mkdir -m 700 .private
(
  umask 077
  openssl rand -hex 32 > .private/key
  openssl rand -hex 32 > .private/agent
  printf 'DECK_KEY=%s\nAGENT_KEY=%s\n' "$(cat .private/key)" "$(cat .private/agent)" > .dev.vars
  node --input-type=module -e "import fs from 'node:fs'; import {parseEnv} from 'node:util'; fs.writeFileSync('.private/secrets.json',JSON.stringify(parseEnv(fs.readFileSync('.dev.vars','utf8'))))"
)
wrangler d1 execute angkey-flashcards --local --file schema.sql
wrangler dev --local --port 8791
```

Open http://127.0.0.1:8791 and use the key in `.private/key`. Run `node --test` for scheduling checks. With the local server running, `node integration.js` checks MCP, access controls, duplicate handling and stale reviews.

## Cloudflare

Use the D1 binding in wrangler.jsonc for this project. For a separate deployment, create a new D1 database and replace the database ID. Check the signed-in account with `wrangler whoami` before applying the schema and deploying.

```sh
wrangler d1 execute angkey-flashcards --remote --file schema.sql
wrangler deploy --secrets-file .private/secrets.json
```

The local and remote databases are separate. Deployment does not copy local words.

## Add words through MCP

Use the Worker's `/mcp` URL with Streamable HTTP. Set the Authorization header to `Bearer ` followed by the key in `.private/agent`. This token only permits additions. Keep the deck key out of agent configuration.

For a local stdio client, run `node /absolute/path/to/mcp-stdio.js`. This uses the local Worker on port 8791. To target a deployment, pass its full HTTPS MCP URL as the next argument. The adapter reads the agent key from the checkout.

The `add_word` tool accepts this input.

```json
{
  "term": "bình minh",
  "meaning": "sunrise",
  "language": "vi",
  "example": "Chúng tôi thức dậy lúc bình minh.",
  "translation": "We woke up at sunrise."
}
```

The language is a BCP 47 code. Adding the same term, language and meaning twice leaves the existing card and schedule intact.
