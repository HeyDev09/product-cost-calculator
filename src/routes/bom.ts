// REST endpoints for Bill of Materials lines (which child parts an assembly needs, and how many).
import { Router } from "express";
import { wouldCreateCycle } from "../costing";
import { execute, inTransaction, queryAll, queryOne } from "../db";
import { asObject, HttpError, requireNumber, requirePartId } from "../validation";

export const bomRouter = Router();

// GET /api/bom/:parentId -> the direct children of one assembly
bomRouter.get("/:parentId", (req, res) => {
  const parentId = req.params.parentId.toUpperCase();
  if (!queryOne(`SELECT 1 FROM parts WHERE id = :id`, { ":id": parentId })) {
    throw new HttpError(404, `Part '${parentId}' not found`);
  }
  const lines = queryAll(
    `SELECT b.parent_id AS parentId, b.child_id AS childId, p.name AS childName, p.kind AS childKind, b.quantity
     FROM bom_items b JOIN parts p ON p.id = b.child_id
     WHERE b.parent_id = :parent
     ORDER BY b.child_id`,
    { ":parent": parentId }
  );
  res.json(lines);
});

// POST /api/bom  { parentId, childId, quantity }
bomRouter.post("/", (req, res) => {
  const body = asObject(req.body);
  const parentId = requirePartId(body, "parentId");
  const childId = requirePartId(body, "childId");
  const quantity = requireNumber(body, "quantity", true);

  const parent = queryOne<{ kind: string }>(`SELECT kind FROM parts WHERE id = :id`, { ":id": parentId });
  if (!parent) throw new HttpError(404, `Part '${parentId}' not found`);
  if (parent.kind !== "assembly") throw new HttpError(400, `'${parentId}' is a purchased part and cannot have a BOM`);
  if (!queryOne(`SELECT 1 FROM parts WHERE id = :id`, { ":id": childId })) throw new HttpError(404, `Part '${childId}' not found`);
  if (queryOne(`SELECT 1 FROM bom_items WHERE parent_id = :p AND child_id = :c`, { ":p": parentId, ":c": childId })) {
    throw new HttpError(409, `'${childId}' is already in the BOM of '${parentId}'; update its quantity instead`);
  }
  if (wouldCreateCycle(parentId, childId)) {
    throw new HttpError(409, `Adding '${childId}' to '${parentId}' would create a loop in the BOM`);
  }

  inTransaction(() =>
    execute(`INSERT INTO bom_items (parent_id, child_id, quantity) VALUES (:p, :c, :q)`, { ":p": parentId, ":c": childId, ":q": quantity })
  );
  res.status(201).json({ parentId, childId, quantity });
});

// PATCH /api/bom/:parentId/:childId  { quantity }
bomRouter.patch("/:parentId/:childId", (req, res) => {
  const parentId = req.params.parentId.toUpperCase();
  const childId = req.params.childId.toUpperCase();
  const quantity = requireNumber(asObject(req.body), "quantity", true);
  const changed = inTransaction(() =>
    execute(`UPDATE bom_items SET quantity = :q WHERE parent_id = :p AND child_id = :c`, { ":q": quantity, ":p": parentId, ":c": childId })
  );
  if (changed === 0) throw new HttpError(404, `BOM line '${parentId} > ${childId}' not found`);
  res.json({ parentId, childId, quantity });
});

// DELETE /api/bom/:parentId/:childId
bomRouter.delete("/:parentId/:childId", (req, res) => {
  const parentId = req.params.parentId.toUpperCase();
  const childId = req.params.childId.toUpperCase();
  const deleted = inTransaction(() => execute(`DELETE FROM bom_items WHERE parent_id = :p AND child_id = :c`, { ":p": parentId, ":c": childId }));
  if (deleted === 0) throw new HttpError(404, `BOM line '${parentId} > ${childId}' not found`);
  res.status(204).end();
});
