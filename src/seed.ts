// Sample data: two products (an office chair and a study table) with multi-level BOMs.
// Costs are in Indian Rupees (INR). The screw SCREW-M6 is used in many places on purpose,
// to show that the roll-up adds up a part correctly when it appears in several sub-assemblies.
import { execute } from "./db";

type SeedPart = [id: string, name: string, kind: "assembly" | "purchased", materialCost: number, labourMinutes: number, sellingPrice: number | null];
type SeedBom = [parentId: string, childId: string, quantity: number];

const parts: SeedPart[] = [
  // Finished products (assemblies with a selling price)
  ["CHAIR", "Ergonomic Office Chair", "assembly", 0, 20, 6500],
  ["TABLE", "Study Table", "assembly", 0, 25, 4200],

  // Sub-assemblies
  ["BASE-ASM", "Base Assembly", "assembly", 0, 8, null],
  ["SEAT-ASM", "Seat Assembly", "assembly", 0, 12, null],
  ["BACK-ASM", "Backrest Assembly", "assembly", 0, 10, null],
  ["ARM-ASM", "Armrest Assembly", "assembly", 0, 5, null],
  ["FRAME-ASM", "Under-Frame Assembly", "assembly", 0, 15, null],

  // Purchased parts (raw materials and bought-in components)
  ["CASTER", "Caster Wheel", "purchased", 45, 0, null],
  ["STAR-BASE", "Nylon Star Base", "purchased", 650, 0, null],
  ["GAS-LIFT", "Gas Lift Cylinder", "purchased", 420, 0, null],
  ["SEAT-SHELL", "Seat Shell (PP plastic)", "purchased", 280, 0, null],
  ["FOAM", "Foam Cushion", "purchased", 190, 0, null],
  ["FABRIC", "Upholstery Fabric (per metre)", "purchased", 220, 0, null],
  ["MECH", "Tilt Mechanism", "purchased", 780, 0, null],
  ["BACK-SHELL", "Back Frame", "purchased", 340, 0, null],
  ["MESH", "Mesh Fabric (per metre)", "purchased", 260, 0, null],
  ["ARM-PAD", "Armrest Pad", "purchased", 75, 0, null],
  ["ARM-BRACKET", "Armrest Bracket (steel)", "purchased", 160, 0, null],
  ["SCREW-M6", "Screw M6 x 20 mm", "purchased", 3, 0, null],
  ["TOP", "Table Top (MDF)", "purchased", 1100, 0, null],
  ["LEG", "Steel Leg", "purchased", 240, 0, null],
  ["RAIL", "Steel Rail", "purchased", 150, 0, null],
];

const bom: SeedBom[] = [
  // Office chair
  ["CHAIR", "BASE-ASM", 1],
  ["CHAIR", "SEAT-ASM", 1],
  ["CHAIR", "BACK-ASM", 1],
  ["CHAIR", "ARM-ASM", 2],
  ["CHAIR", "SCREW-M6", 4],
  ["BASE-ASM", "STAR-BASE", 1],
  ["BASE-ASM", "CASTER", 5],
  ["BASE-ASM", "GAS-LIFT", 1],
  ["SEAT-ASM", "SEAT-SHELL", 1],
  ["SEAT-ASM", "FOAM", 1],
  ["SEAT-ASM", "FABRIC", 0.6],
  ["SEAT-ASM", "MECH", 1],
  ["SEAT-ASM", "SCREW-M6", 8],
  ["BACK-ASM", "BACK-SHELL", 1],
  ["BACK-ASM", "MESH", 0.5],
  ["BACK-ASM", "SCREW-M6", 6],
  ["ARM-ASM", "ARM-PAD", 1],
  ["ARM-ASM", "ARM-BRACKET", 1],
  ["ARM-ASM", "SCREW-M6", 4],

  // Study table
  ["TABLE", "TOP", 1],
  ["TABLE", "LEG", 4],
  ["TABLE", "FRAME-ASM", 1],
  ["TABLE", "SCREW-M6", 8],
  ["FRAME-ASM", "RAIL", 4],
  ["FRAME-ASM", "SCREW-M6", 8],
];

export function seedDatabase(): void {
  for (const [id, name, kind, materialCost, labourMinutes, sellingPrice] of parts) {
    execute(
      `INSERT INTO parts (id, name, kind, material_cost, labour_minutes, selling_price)
       VALUES (:id, :name, :kind, :materialCost, :labourMinutes, :sellingPrice)`,
      { ":id": id, ":name": name, ":kind": kind, ":materialCost": materialCost, ":labourMinutes": labourMinutes, ":sellingPrice": sellingPrice }
    );
  }
  for (const [parentId, childId, quantity] of bom) {
    execute(
      `INSERT INTO bom_items (parent_id, child_id, quantity) VALUES (:parentId, :childId, :quantity)`,
      { ":parentId": parentId, ":childId": childId, ":quantity": quantity }
    );
  }
  execute(`INSERT INTO settings (id, labour_rate_per_hour, overhead_pct) VALUES (1, 300, 15)`);
}
