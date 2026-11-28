import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { env } from "../config/env";

/** node-pg is more reliable without Neon’s channel_binding=require. */
function poolConnectionString(url: string) {
  try {
    const u = new URL(url);
    u.searchParams.delete("channel_binding");
    if (!u.searchParams.has("sslmode")) u.searchParams.set("sslmode", "require");
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * Neon pooler + scale-to-zero: keep the pool small, drop idle sockets early,
 * and allow longer connect time for cold starts.
 */
const pool = new Pool({
  connectionString: poolConnectionString(env.DATABASE_URL),
  max: 8,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 20_000,
  keepAlive: true,
  allowExitOnIdle: true,
});

pool.on("error", (err) => {
  console.error("[pg pool]", err.message);
});

const adapter = new PrismaPg(pool, {
  onPoolError: (err) => console.error("[prisma-pg pool]", err.message),
  onConnectionError: (err) => console.error("[prisma-pg conn]", err.message),
});

export const prisma = new PrismaClient({ adapter });
