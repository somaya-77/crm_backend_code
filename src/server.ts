import "./config"; // must be first: loads/validates the environment before anything else
import { app } from "./app";
import { config } from "./config";
import { startJobs } from "./lib/jobs";
import { prisma } from "./lib/prisma";

// Server
const server = app.listen(config.port, () => console.log(`CRM API listening on :${config.port}`));

const stopJobs = startJobs();

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received: closing server`);
  stopJobs();
  const force = setTimeout(() => process.exit(1), 10_000); // never hang forever
  (force as unknown as { unref?: () => void }).unref?.();
  server.close(async () => {
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  });
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => console.error("unhandledRejection", reason));
process.on("uncaughtException", (err) => {
  console.error("uncaughtException", err);
  void shutdown("uncaughtException");
});
