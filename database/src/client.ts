import { MongoClient, type Db } from "mongodb";

const isProduction = process.env.NODE_ENV === "production";
const rawUri = process.env.MONGODB_URI?.trim();

if (isProduction && !rawUri) {
  throw new Error("MONGODB_URI is required in production; refusing insecure fallback.");
}

const connectionUri = rawUri || "mongodb://localhost:27017/abroad_aspirants";

export const mongoClient = new MongoClient(connectionUri, {
  maxPoolSize: Number(process.env.DB_POOL_MAX ?? 20),
  serverSelectionTimeoutMS: 5_000,
  connectTimeoutMS: 5_000,
});

let connectedDb: Db | null = null;

export function resolveDbName(uri: string): string {
  const explicit = process.env.MONGODB_DB_NAME?.trim();
  if (explicit) return explicit;
  try {
    const parsed = new URL(uri);
    const pathName = parsed.pathname.replace(/^\//, "").split("/")[0];
    if (pathName) return pathName;
  } catch {
    // ignore malformed URI fallback
  }
  return "abroad_aspirants";
}

export async function getMongoDb(): Promise<Db> {
  if (!connectedDb) {
    await mongoClient.connect();
    connectedDb = mongoClient.db(resolveDbName(connectionUri));
  }
  return connectedDb;
}

export async function closeDb(): Promise<void> {
  await mongoClient.close();
  connectedDb = null;
}
