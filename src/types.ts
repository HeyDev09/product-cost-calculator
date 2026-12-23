// Shared TypeScript types used across the backend.

/** "assembly" is built from other parts; "purchased" is bought from a supplier. */
export type PartKind = "assembly" | "purchased";

/** One row of the parts table. */
export interface Part {
  id: string;
  name: string;
  kind: PartKind;
  materialCost: number; // cost to buy one unit (purchased parts); 0 for assemblies
  labourMinutes: number; // minutes of work to make/assemble one unit of this part
  sellingPrice: number | null; // only finished products have a selling price
}

/** One line of a Bill of Materials: "parent needs `quantity` of child". */
export interface BomItem {
  parentId: string;
  childId: string;
  quantity: number;
}

/** Global cost rates used by the calculation. */
export interface Settings {
  labourRatePerHour: number; // INR per hour of labour
  overheadPct: number; // overhead as a % of (material + labour)
}

/** One line of the exploded (flattened) BOM, with costs for the total quantity needed. */
export interface ExplodedLine {
  partId: string;
  name: string;
  kind: PartKind;
  level: number; // 0 = the product itself, 1 = its direct children, ...
  path: string; // e.g. "CHAIR > SEAT-ASM > SCREW-M6"
  totalQty: number; // quantity needed for ONE unit of the product
  unitMaterialCost: number;
  labourMinutes: number;
  materialCost: number; // totalQty * unitMaterialCost
  labourCost: number; // totalQty * labourMinutes/60 * labour rate
}

/** The full cost result for one product. */
export interface CostBreakdown {
  productId: string;
  productName: string;
  settings: Settings;
  lines: ExplodedLine[];
  materialCost: number;
  labourCost: number;
  overheadCost: number;
  totalCost: number;
  sellingPrice: number | null;
  margin: number | null; // sellingPrice - totalCost
  marginPct: number | null; // margin / sellingPrice * 100
}

/** Changes to try in a what-if simulation. Nothing here is saved to the database. */
export interface Scenario {
  materialCosts?: { partId: string; materialCost: number }[];
  quantities?: { parentId: string; childId: string; quantity: number }[];
  labourRatePerHour?: number;
  overheadPct?: number;
  sellingPrice?: number;
}

export interface SimulationResult {
  baseline: CostBreakdown;
  scenario: CostBreakdown;
  difference: {
    materialCost: number;
    labourCost: number;
    overheadCost: number;
    totalCost: number;
    margin: number | null;
  };
}
