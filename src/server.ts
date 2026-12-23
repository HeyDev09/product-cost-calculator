// Entry point: creates the Express app, connects the routes, and starts the HTTP server.
import express, { NextFunction, Request, Response } from "express";
import path from "node:path";
import { initDb } from "./db";
import { bomRouter } from "./routes/bom";
import { partsRouter } from "./routes/parts";
import { productsRouter } from "./routes/products";
import { settingsRouter } from "./routes/settings";
import { HttpError } from "./validation";

export function createApp() {
  const app = express();

  app.use(express.json()); // parse JSON request bodies into req.body
  app.use(express.static(path.join(__dirname, "..", "public"))); // serve the frontend (index.html, app.js, styles.css)

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.use("/api/parts", partsRouter);
  app.use("/api/bom", bomRouter);
  app.use("/api/products", productsRouter);
  app.use("/api/settings", settingsRouter);

  // Unknown /api route -> 404 in JSON
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // Error handler: Express 5 sends any error thrown in a route here.
  // HttpError -> its own status; malformed JSON -> 400; anything else -> 500.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({ error: "Request body is not valid JSON" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}

async function main() {
  const dbFile = path.join(__dirname, "..", "data", "costing.sqlite");
  await initDb(dbFile);
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => {
    console.log(`Product Cost Calculator running at http://localhost:${port}`);
  });
}

// Only start the server when this file is run directly (not when tests import createApp).
if (require.main === module) {
  main().catch((err) => {
    console.error("Failed to start:", err);
    process.exit(1);
  });
}
