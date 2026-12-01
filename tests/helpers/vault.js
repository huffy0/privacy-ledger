import { setup, setSession, defaults } from '../../extension/storage/vault.js';

function area(data) {
  return {
    async get(keys) {
      if (!keys) return structuredClone(data);
      const result = {};
      for (const key of Array.isArray(keys) ? keys : [keys]) if (key in data) result[key] = structuredClone(data[key]);
      return result;
    },
    async set(update) { Object.assign(data, structuredClone(update)); },
    async remove(key) { delete data[key]; }
  };
}
export const pass = 'synthetic test ledger passphrase';
let fixture;
export async function installStore(initial) {
  const data = structuredClone(initial || fixture?.data || {});
  globalThis.chrome = { storage: { local: area(data), session: area({}) },
    alarms: { create: async () => {}, clear: async () => {} } };
  const secret = initial || !fixture ? await setup(pass) : fixture.secret;
  await setSession(secret, defaults, [1]);
  if (!fixture && !initial) fixture = { secret, data: structuredClone(data) };
  return data;
}
