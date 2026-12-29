// Local stdio clients can use the add-only endpoint without copying a token into config.
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
const token = readFileSync(new URL('./.private/agent', import.meta.url), 'utf8').trim()
const endpoint = process.argv[2] || 'http://127.0.0.1:8791/mcp'
for await (const line of createInterface({ input: process.stdin })) {
  let message
  try {
    message = JSON.parse(line)
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: line,
    })
    if (!response.ok) {
      throw Error('Angkey returned HTTP ' + response.status)
    }
    if (message.id !== undefined) {
      console.log(JSON.stringify(await response.json()))
    }
  } catch (error) {
    if (message?.id !== undefined) {
      console.log(
        JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32603, message: error instanceof Error ? error.message : String(error) },
        }),
      )
    }
  }
}
