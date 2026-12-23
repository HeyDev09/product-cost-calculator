// REST endpoints for the global cost rates (labour rate and overhead %).
import { Router } from "express";
import { getSettings } from "../costing";
import { execute, inTransaction } from "../db";
import { asObject, optionalNumber } from "../validation";

export const settingsRouter = Router();

// GET /api/settings
settingsRouter.get("/", (_req, res) => {
  res.json(getSettings());
});

// PATCH /api/settings  { labourRatePerHour?, overheadPct? }
settingsRouter.patch("/", (req, res) => {
  const body = asObject(req.body);
  const current = getSettings();
  const labourRatePerHour = optionalNumber(body, "labourRatePerHour") ?? current.labourRatePerHour;
  const overheadPct = optionalNumber(body, "overheadPct") ?? current.overheadPct;
  inTransaction(() =>
    execute(`UPDATE settings SET labour_rate_per_hour = :r, overhead_pct = :o WHERE id = 1`, { ":r": labourRatePerHour, ":o": overheadPct })
  );
  res.json(getSettings());
});
