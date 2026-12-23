// Automated tests. Run with: npm test
// They use a fresh in-memory database with the sample data, start the API on a random port,
// and check the results against costs worked out by hand.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { initDb } from "../src/db";
import { createApp } from "../src/server";

let server: Server;
let base = "";

before(async () => {
  await initDb(null); // in-memory, nothing written to disk
  server = createApp().listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

async function api(method: string, url: string, body?: unknown) {
  const res = await fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

describe("cost roll-up", () => {
  test("office chair matches the hand calculation", async () => {
    // Material: base 1295 + seat 1406 + back 488 + 2 armrests 494 + 4 screws 12 = 3695
    // Labour:   20 + 8 + 12 + 10 + 2*5 = 60 minutes = 1 hour * 300 = 300
    // Overhead: 15% of (3695 + 300) = 599.25
    const { status, data } = await api("GET", "/api/products/CHAIR/cost");
    assert.equal(status, 200);
    assert.equal(data.materialCost, 3695);
    assert.equal(data.labourCost, 300);
    assert.equal(data.overheadCost, 599.25);
    assert.equal(data.totalCost, 4594.25);
    assert.equal(data.margin, 1905.75);
    assert.equal(data.marginPct, 29.32);
  });

  test("a part used in several sub-assemblies is counted on every path", async () => {
    const { data } = await api("GET", "/api/products/CHAIR/cost");
    const screws = data.lines.filter((l: { partId: string }) => l.partId === "SCREW-M6");
    const totalScrews = screws.reduce((s: number, l: { totalQty: number }) => s + l.totalQty, 0);
    assert.equal(screws.length, 4); // chair, seat, back, armrest
    assert.equal(totalScrews, 4 + 8 + 6 + 2 * 4); // 26
  });
});

describe("what-if simulation", () => {
  test("changes the scenario but never the saved data", async () => {
    const sim = await api("POST", "/api/products/CHAIR/simulate", {
      materialCosts: [{ partId: "MECH", materialCost: 900 }], // was 780 -> +120
    });
    assert.equal(sim.status, 200);
    assert.equal(sim.data.difference.materialCost, 120);
    assert.equal(sim.data.difference.overheadCost, 18); // 15% of 120
    assert.equal(sim.data.difference.totalCost, 138);

    const part = await api("GET", "/api/parts/MECH");
    assert.equal(part.data.materialCost, 780); // still the original price
  });

  test("unknown part in a scenario returns 404 and leaves data unchanged", async () => {
    const sim = await api("POST", "/api/products/CHAIR/simulate", {
      materialCosts: [{ partId: "CASTER", materialCost: 1 }, { partId: "NOPE", materialCost: 1 }],
    });
    assert.equal(sim.status, 404);
    const caster = await api("GET", "/api/parts/CASTER");
    assert.equal(caster.data.materialCost, 45);
  });
});

describe("validation and BOM rules", () => {
  test("a BOM loop is rejected", async () => {
    const res = await api("POST", "/api/bom", { parentId: "SEAT-ASM", childId: "CHAIR", quantity: 1 });
    assert.equal(res.status, 409);
  });

  test("quantity must be greater than 0", async () => {
    const res = await api("PATCH", "/api/bom/CHAIR/ARM-ASM", { quantity: -2 });
    assert.equal(res.status, 400);
  });

  test("a part still used in a BOM cannot be deleted", async () => {
    const res = await api("DELETE", "/api/parts/SCREW-M6");
    assert.equal(res.status, 409);
  });

  test("create a part, add it to a BOM, and the cost goes up", async () => {
    const before = (await api("GET", "/api/products/TABLE/cost")).data.materialCost;
    assert.equal((await api("POST", "/api/parts", { id: "GROMMET", name: "Cable Grommet", kind: "purchased", materialCost: 25 })).status, 201);
    assert.equal((await api("POST", "/api/bom", { parentId: "TABLE", childId: "GROMMET", quantity: 2 })).status, 201);
    const afterCost = (await api("GET", "/api/products/TABLE/cost")).data.materialCost;
    assert.equal(afterCost - before, 50);
  });
});
