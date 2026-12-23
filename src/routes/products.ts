// REST endpoints for finished products: list them, get their rolled-up cost, run what-if simulations.
import { Router } from "express";
import { calculateCost, simulate } from "../costing";
import { queryAll } from "../db";
import { Scenario } from "../types";
import { asObject, HttpError, optionalNumber, requireNumber, requirePartId } from "../validation";

export const productsRouter = Router();

// GET /api/products -> every assembly that has a selling price, with its cost summary
productsRouter.get("/", (_req, res) => {
  const products = queryAll<{ id: string }>(
    `SELECT id FROM parts WHERE kind = 'assembly' AND selling_price IS NOT NULL ORDER BY name`
  );
  res.json(
    products.map(({ id }) => {
      const c = calculateCost(id);
      return {
        id,
        name: c.productName,
        totalCost: c.totalCost,
        sellingPrice: c.sellingPrice,
        margin: c.margin,
        marginPct: c.marginPct,
      };
    })
  );
});

// GET /api/products/:id/cost -> full cost breakdown (every BOM line + totals)
productsRouter.get("/:id/cost", (req, res) => {
  res.json(calculateCost(req.params.id.toUpperCase()));
});

// POST /api/products/:id/simulate -> what-if: baseline vs scenario. Nothing is saved.
// Body example:
// {
//   "materialCosts": [{ "partId": "MECH", "materialCost": 900 }],
//   "quantities":    [{ "parentId": "SEAT-ASM", "childId": "FABRIC", "quantity": 0.8 }],
//   "labourRatePerHour": 350,
//   "overheadPct": 18,
//   "sellingPrice": 6900
// }
productsRouter.post("/:id/simulate", (req, res) => {
  const body = asObject(req.body);
  const scenario: Scenario = {
    labourRatePerHour: optionalNumber(body, "labourRatePerHour"),
    overheadPct: optionalNumber(body, "overheadPct"),
    sellingPrice: optionalNumber(body, "sellingPrice"),
  };

  if (body.materialCosts !== undefined) {
    if (!Array.isArray(body.materialCosts)) throw new HttpError(400, "'materialCosts' must be an array");
    scenario.materialCosts = body.materialCosts.map((m) => {
      const o = asObject(m);
      return { partId: requirePartId(o, "partId"), materialCost: requireNumber(o, "materialCost") };
    });
  }
  if (body.quantities !== undefined) {
    if (!Array.isArray(body.quantities)) throw new HttpError(400, "'quantities' must be an array");
    scenario.quantities = body.quantities.map((q) => {
      const o = asObject(q);
      return { parentId: requirePartId(o, "parentId"), childId: requirePartId(o, "childId"), quantity: requireNumber(o, "quantity", true) };
    });
  }

  res.json(simulate(req.params.id.toUpperCase(), scenario));
});
