// Load .env for every start mode (tsx, node dist/...). dotenv never overrides variables that are already set.
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("dotenv/config");
} catch {
  // dotenv not installed: fall back to Node's built-in loader (Node >= 20.12)
  try {
    (process as unknown as { loadEnvFile?: () => void }).loadEnvFile?.();
  } catch {
    /* no .env file: variables come from the real environment */
  }
}

const isProd = process.env.NODE_ENV === "production";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

// A forged JWT secret = anyone can log in as anyone. In production a weak or missing secret stops the server.
const jwtSecret = process.env.JWT_SECRET ?? "";
if (isProd) {
  if (jwtSecret.length < 32) throw new Error("JWT_SECRET must be a random string of at least 32 characters in production");
  required("DATABASE_URL");
  required("SETTINGS_ENCRYPTION_KEY");
} else if (!jwtSecret) {
  console.warn("JWT_SECRET is not set: using an insecure development secret");
}

const encKey = process.env.SETTINGS_ENCRYPTION_KEY;
if (encKey && !/^[0-9a-fA-F]{64}$/.test(encKey)) {
  throw new Error("SETTINGS_ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)");
}

const port = Number(process.env.PORT ?? 4000);
if (!Number.isInteger(port) || port <= 0) throw new Error("PORT must be a positive integer");

export const config = {
  isProd,
  port,
  jwtSecret: jwtSecret || "dev-secret-change-me",
  corsOrigin: (process.env.CORS_ORIGIN ?? "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean),
  // number of reverse proxies in front of the API (nginx = 1). Use 0 when the API is exposed directly,
  // otherwise clients can spoof their IP and bypass the rate limits.
  trustProxyHops: Number(process.env.TRUST_PROXY_HOPS ?? 1),
  // background jobs (follow-up tasks for forgotten deals). Safe with several instances: they use a DB lease.
  jobsEnabled: process.env.JOBS_ENABLED !== "false",
  jobsIntervalMinutes: Math.max(5, Number(process.env.JOBS_INTERVAL_MINUTES ?? 60) || 60)
};
