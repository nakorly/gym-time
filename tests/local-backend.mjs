// Shared by the tests that need the real server side running on this computer
// (see backend/README.md for how to start it).

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const localStatus = () =>
  JSON.parse(execFileSync('npx', ['--yes', 'supabase', 'status', '-o', 'json'], { cwd: fileURLToPath(new URL('../backend', import.meta.url)), stdio: ['ignore', 'pipe', 'ignore'] }).toString());

export const LOCAL = {
  supabaseUrl: process.env.SUPABASE_URL || 'http://127.0.0.1:54321',
  supabaseKey: process.env.SUPABASE_KEY || 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH', // the local stack's fixed demo key
  mailUrl: process.env.MAILPIT_URL || 'http://127.0.0.1:54324',
  // The local stack's admin key, asked for when needed so that no key is kept in the repository.
  get serviceKey() {
    return process.env.SUPABASE_SERVICE_KEY || localStatus().SECRET_KEY;
  },
};

// Reads the newest sign-in code sent to an address from the local test mailbox.
export async function emailedCode(address, mailUrl = LOCAL.mailUrl) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const list = await (await fetch(`${mailUrl}/api/v1/messages?limit=200`)).json();
    const newest = list.messages?.find((m) => m.To?.some((to) => to.Address === address)); // newest first
    if (newest) {
      const message = await (await fetch(`${mailUrl}/api/v1/message/${newest.ID}`)).json();
      await fetch(`${mailUrl}/api/v1/messages`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ IDs: [newest.ID] }) });
      const code = message.Text.match(/\b\d{6}\b/)?.[0];
      if (code) return code;
      throw new Error(`The sign-in email had no code in it:\n${message.Text}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No sign-in email arrived for ${address}`);
}
