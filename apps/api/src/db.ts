import fs from "node:fs/promises";
import path from "node:path";
import { DB } from "./types";

const dataDir = path.resolve(process.env.DATA_DIR || "./data");
const dbPath = path.join(dataDir, "db.json");
let queue: Promise<unknown> = Promise.resolve();

const empty = (): DB => ({ users: [], documents: [], chunks: [], chats: [] });
export async function initDb() {
  await fs.mkdir(dataDir, { recursive: true });
  try { await fs.access(dbPath); } catch { await fs.writeFile(dbPath, JSON.stringify(empty(), null, 2)); }
}
export async function readDb(): Promise<DB> {
  await initDb();
  try { return JSON.parse(await fs.readFile(dbPath, "utf8")) as DB; }
  catch { throw new Error("Database file is unreadable. Restore data/db.json from backup."); }
}
export async function writeDb(db: DB): Promise<void> {
  const run = async () => {
    await initDb();
    const tmp = `${dbPath}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
    await fs.rename(tmp, dbPath);
  };
  queue = queue.then(run, run);
  await queue as Promise<void>;
}
