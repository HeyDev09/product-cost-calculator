// REST endpoints for parts: list, read, create, update, delete.
import { Router } from "express";
import { execute, inTransaction, queryAll, queryOne } from "../db";
import { Part } from "../types";
import { asObject, HttpError, optionalNumber, requireNumber, requirePartId, requireString } from "../validation";

export const partsRouter = Router();

const SELECT_PART = `
  SELECT id, name, kind,
         material_cost  AS materialCost,
         labour_minutes AS labourMinutes,
         selling_price  AS sellingPrice
  FROM parts`;

// GET /api/parts            -> all parts
// GET /api/parts?kind=purchased -> only purchased parts
partsRouter.get("/", (req, res) => {
  const kind = req.query.kind;
  if (kind !== undefined && kind !== "assembly" && kind !== "purchased") {
    throw new HttpError(400, "kind must be 'assembly' or 'purchased'");
  }
  const parts = kind
    ? queryAll<Part>(`${SELECT_PART} WHERE kind = :kind ORDER BY kind, id`, { ":kind": kind })
    : queryAll<Part>(`${SELECT_PART} ORDER BY kind, id`);
  res.json(parts);
});

// GET /api/parts/:id
partsRouter.get("/:id", (req, res) => {
  const part = queryOne<Part>(`${SELECT_PART} WHERE id = :id`, { ":id": req.params.id.toUpperCase() });
  if (!part) throw new HttpError(404, `Part '${req.params.id}' not found`);
  res.json(part);
});

// POST /api/parts  { id, name, kind, materialCost, labourMinutes, sellingPrice? }
partsRouter.post("/", (req, res) => {
  const body = asObject(req.body);
  const id = requirePartId(body, "id");
  const name = requireString(body, "name");
  const kind = body.kind;
  if (kind !== "assembly" && kind !== "purchased") throw new HttpError(400, "'kind' must be 'assembly' or 'purchased'");
  const materialCost = kind === "assembly" ? 0 : requireNumber(body, "materialCost");
  const labourMinutes = optionalNumber(body, "labourMinutes") ?? 0;
  const sellingPrice = optionalNumber(body, "sellingPrice") ?? null;

  if (queryOne(`SELECT 1 FROM parts WHERE id = :id`, { ":id": id })) {
    throw new HttpError(409, `Part '${id}' already exists`);
  }
  inTransaction(() =>
    execute(
      `INSERT INTO parts (id, name, kind, material_cost, labour_minutes, selling_price)
       VALUES (:id, :name, :kind, :materialCost, :labourMinutes, :sellingPrice)`,
      { ":id": id, ":name": name, ":kind": kind, ":materialCost": materialCost, ":labourMinutes": labourMinutes, ":sellingPrice": sellingPrice }
    )
  );
  res.status(201).json(queryOne<Part>(`${SELECT_PART} WHERE id = :id`, { ":id": id }));
});

// PATCH /api/parts/:id  { name?, materialCost?, labourMinutes?, sellingPrice? (number or null) }
partsRouter.patch("/:id", (req, res) => {
  const id = req.params.id.toUpperCase();
  const existing = queryOne<Part>(`${SELECT_PART} WHERE id = :id`, { ":id": id });
  if (!existing) throw new HttpError(404, `Part '${id}' not found`);

  const body = asObject(req.body);
  const name = body.name === undefined ? existing.name : requireString(body, "name");
  const materialCost = optionalNumber(body, "materialCost") ?? existing.materialCost;
  const labourMinutes = optionalNumber(body, "labourMinutes") ?? existing.labourMinutes;
  const sellingPrice =
    body.sellingPrice === undefined ? existing.sellingPrice : body.sellingPrice === null ? null : requireNumber(body, "sellingPrice");

  if (existing.kind === "assembly" && materialCost !== 0) {
    throw new HttpError(400, "An assembly's material cost comes from its BOM; set it on its child parts instead");
  }

  inTransaction(() =>
    execute(
      `UPDATE parts SET name = :name, material_cost = :materialCost, labour_minutes = :labourMinutes, selling_price = :sellingPrice
       WHERE id = :id`,
      { ":id": id, ":name": name, ":materialCost": materialCost, ":labourMinutes": labourMinutes, ":sellingPrice": sellingPrice }
    )
  );
  res.json(queryOne<Part>(`${SELECT_PART} WHERE id = :id`, { ":id": id }));
});

// DELETE /api/parts/:id  (refused while another BOM still uses the part)
partsRouter.delete("/:id", (req, res) => {
  const id = req.params.id.toUpperCase();
  const usedIn = queryAll<{ parentId: string }>(`SELECT parent_id AS parentId FROM bom_items WHERE child_id = :id`, { ":id": id });
  if (usedIn.length > 0) {
    throw new HttpError(409, `Part '${id}' is used in: ${usedIn.map((u) => u.parentId).join(", ")}. Remove it from those BOMs first.`);
  }
  const deleted = inTransaction(() => execute(`DELETE FROM parts WHERE id = :id`, { ":id": id }));
  if (deleted === 0) throw new HttpError(404, `Part '${id}' not found`);
  res.status(204).end();
});
