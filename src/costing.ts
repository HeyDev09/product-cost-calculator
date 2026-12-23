// The calculation engine: rolls up the cost of a product through its multi-level BOM,
// and runs what-if simulations without changing the saved data.
import { execute, inRolledBackTransaction, queryAll, queryOne } from "./db";
import { CostBreakdown, ExplodedLine, PartKind, Scenario, Settings, SimulationResult } from "./types";
import { HttpError } from "./validation";

/** Safety limit: a BOM deeper than this is treated as an error (protects against loops). */
const MAX_BOM_DEPTH = 20;

/**
 * Recursive CTE that "explodes" the BOM of :root into one row per path.
 *
 * - The first SELECT (the anchor) starts with the product itself, quantity 1, level 0.
 * - The second SELECT (the recursive part) joins each row found so far to its children
 *   in bom_items and multiplies the quantities: if a chair needs 2 armrests and each
 *   armrest needs 4 screws, the screws row gets 2 * 4 = 8.
 * - It repeats until no new children are found.
 *
 * A part that appears under two different parents shows up as two rows (two paths),
 * so adding all rows counts it correctly.
 */
const EXPLODE_BOM_SQL = `
WITH RECURSIVE exploded(part_id, total_qty, level, path) AS (
  SELECT :root, 1.0, 0, :root
  UNION ALL
  SELECT b.child_id,
         e.total_qty * b.quantity,
         e.level + 1,
         e.path || ' > ' || b.child_id
  FROM bom_items AS b
  JOIN exploded  AS e ON b.parent_id = e.part_id
  WHERE e.level < ${MAX_BOM_DEPTH}
)
SELECT e.part_id        AS partId,
       p.name           AS name,
       p.kind           AS kind,
       e.level          AS level,
       e.path           AS path,
       e.total_qty      AS totalQty,
       p.material_cost  AS unitMaterialCost,
       p.labour_minutes AS labourMinutes
FROM exploded AS e
JOIN parts    AS p ON p.id = e.part_id
ORDER BY e.path;
`;

interface ExplodedRow {
  partId: string;
  name: string;
  kind: PartKind;
  level: number;
  path: string;
  totalQty: number;
  unitMaterialCost: number;
  labourMinutes: number;
}

/** Rounds money to 2 decimal places (paise) so results don't show 1299.9999999. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function getSettings(): Settings {
  const row = queryOne<Settings>(
    `SELECT labour_rate_per_hour AS labourRatePerHour, overhead_pct AS overheadPct FROM settings WHERE id = 1`
  );
  if (!row) throw new Error("Settings row is missing");
  return row;
}

/** Calculates the full cost breakdown of one unit of `productId`. */
export function calculateCost(productId: string): CostBreakdown {
  const product = queryOne<{ name: string; sellingPrice: number | null }>(
    `SELECT name, selling_price AS sellingPrice FROM parts WHERE id = :id`,
    { ":id": productId }
  );
  if (!product) throw new HttpError(404, `Part '${productId}' not found`);

  const settings = getSettings();
  const rows = queryAll<ExplodedRow>(EXPLODE_BOM_SQL, { ":root": productId });

  if (rows.some((r) => r.level >= MAX_BOM_DEPTH)) {
    throw new HttpError(422, `BOM of '${productId}' is deeper than ${MAX_BOM_DEPTH} levels (possible loop)`);
  }

  // Cost each line for the total quantity needed per ONE finished product.
  const lines: ExplodedLine[] = rows.map((r) => ({
    ...r,
    materialCost: round2(r.totalQty * r.unitMaterialCost),
    labourCost: round2(r.totalQty * (r.labourMinutes / 60) * settings.labourRatePerHour),
  }));

  // Roll up: add every line. Overhead is a percentage of the direct cost (material + labour).
  const materialCost = round2(lines.reduce((sum, l) => sum + l.materialCost, 0));
  const labourCost = round2(lines.reduce((sum, l) => sum + l.labourCost, 0));
  const overheadCost = round2(((materialCost + labourCost) * settings.overheadPct) / 100);
  const totalCost = round2(materialCost + labourCost + overheadCost);

  const sellingPrice = product.sellingPrice;
  const margin = sellingPrice === null ? null : round2(sellingPrice - totalCost);
  const marginPct = sellingPrice === null || sellingPrice === 0 || margin === null ? null : round2((margin / sellingPrice) * 100);

  return {
    productId,
    productName: product.name,
    settings,
    lines,
    materialCost,
    labourCost,
    overheadCost,
    totalCost,
    sellingPrice,
    margin,
    marginPct,
  };
}

/**
 * What-if simulation. Applies the scenario's changes inside a transaction,
 * calculates the cost, and then ROLLS BACK, so the saved data never changes.
 */
export function simulate(productId: string, scenario: Scenario): SimulationResult {
  const baseline = calculateCost(productId);

  const scenarioResult = inRolledBackTransaction(() => {
    for (const m of scenario.materialCosts ?? []) {
      const changed = execute(`UPDATE parts SET material_cost = :cost WHERE id = :id`, {
        ":cost": m.materialCost,
        ":id": m.partId,
      });
      if (changed === 0) throw new HttpError(404, `Part '${m.partId}' not found`);
    }
    for (const q of scenario.quantities ?? []) {
      const changed = execute(
        `UPDATE bom_items SET quantity = :qty WHERE parent_id = :parent AND child_id = :child`,
        { ":qty": q.quantity, ":parent": q.parentId, ":child": q.childId }
      );
      if (changed === 0) throw new HttpError(404, `BOM line '${q.parentId} > ${q.childId}' not found`);
    }
    if (scenario.labourRatePerHour !== undefined) {
      execute(`UPDATE settings SET labour_rate_per_hour = :v WHERE id = 1`, { ":v": scenario.labourRatePerHour });
    }
    if (scenario.overheadPct !== undefined) {
      execute(`UPDATE settings SET overhead_pct = :v WHERE id = 1`, { ":v": scenario.overheadPct });
    }
    if (scenario.sellingPrice !== undefined) {
      execute(`UPDATE parts SET selling_price = :v WHERE id = :id`, { ":v": scenario.sellingPrice, ":id": productId });
    }
    return calculateCost(productId);
  });

  const diff = (a: number, b: number) => round2(b - a);
  return {
    baseline,
    scenario: scenarioResult,
    difference: {
      materialCost: diff(baseline.materialCost, scenarioResult.materialCost),
      labourCost: diff(baseline.labourCost, scenarioResult.labourCost),
      overheadCost: diff(baseline.overheadCost, scenarioResult.overheadCost),
      totalCost: diff(baseline.totalCost, scenarioResult.totalCost),
      margin:
        baseline.margin === null || scenarioResult.margin === null ? null : diff(baseline.margin, scenarioResult.margin),
    },
  };
}

/**
 * Returns true if `childId` already contains `parentId` somewhere below it.
 * Adding parent > child in that case would create a loop (A contains B contains A).
 * Uses another recursive CTE, this time walking DOWN from the child.
 */
export function wouldCreateCycle(parentId: string, childId: string): boolean {
  if (parentId === childId) return true;
  const row = queryOne<{ found: number }>(
    `WITH RECURSIVE below(part_id) AS (
       SELECT :child
       UNION
       SELECT b.child_id FROM bom_items b JOIN below ON b.parent_id = below.part_id
     )
     SELECT COUNT(*) AS found FROM below WHERE part_id = :parent`,
    { ":child": childId, ":parent": parentId }
  );
  return (row?.found ?? 0) > 0;
}
