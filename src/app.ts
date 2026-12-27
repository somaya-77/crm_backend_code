import cors from "cors";
import helmet from "helmet";
import express from "express";
import { config } from "./config";
import { prisma } from "./lib/prisma";
import { errorHandler } from "./lib/http";
import rateLimit from "express-rate-limit";
// Routes
import activities from "./routes/activities";
import admin from "./routes/admin";
import auth from "./routes/auth";
import commissions from "./routes/commissions";
import customers from "./routes/customers";
import dashboard from "./routes/dashboard";
import deals from "./routes/deals";
import invoices from "./routes/invoices";
import messages from "./routes/messages";
import tasks from "./routes/tasks";
import templates from "./routes/templates";
import tenant from "./routes/tenant";
import users from "./routes/users";
import webhooks from "./routes/webhooks";
import profile from "./routes/profile";
import notifications from "./routes/notifications";


export const app = express();

if (config.trustProxyHops > 0) app.set("trust proxy", config.trustProxyHops);

app.use(helmet());
app.use(cors({ origin: config.corsOrigin, credentials: true }));

// Small body limit everywhere EXCEPT the Excel import. The import route has its own 5mb parser that runs
// AFTER authentication + role check (see routes/customers.ts), so anonymous clients can never make the
// server parse a 5mb body.
const smallJson = express.json({ limit: "100kb" });
app.use((req, res, next) =>
  req.method === "POST" && req.path === "/api/v1/customers/import" ? next() : smallJson(req, res, next)
);

// express-rate-limit v7 uses `limit`; on v6 rename it to `max`
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const webhookLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false });

app.get("/health", (_req, res) => res.json({ ok: true })); // process is up
app.get("/health/ready", async (_req, res) => {
  // for the load balancer / docker healthcheck: can we reach the database?
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

const api = express.Router();

api.use("/auth", authLimiter, auth);
api.use("/webhooks", webhookLimiter, webhooks);
api.use(apiLimiter);
api.use("/profile", profile);
api.use("/notifications", notifications);
api.use("/admin", admin);
api.use("/tenant", tenant);
api.use("/users", users);
api.use("/customers", customers);
api.use("/deals", deals);
api.use("/tasks", tasks);
api.use("/templates", templates);
api.use("/commissions", commissions);
api.use("/activities", activities);
api.use("/invoices", invoices);
api.use("/messages", messages);
api.use("/dashboard", dashboard);
app.use("/api/v1", api);

app.use((_req, res) => res.status(404).json({ error: "Not found" }));
app.use(errorHandler);


export default app;
