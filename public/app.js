// Frontend logic (plain JavaScript, no framework).
// It calls the REST API with fetch(), then builds the page from the JSON it gets back.

// ---------- small helpers ----------

/** Calls the API and returns the parsed JSON. Throws an Error with the server's message on failure. */
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return null;
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const inr = (n) =>
  n === null || n === undefined ? "–" : "₹" + Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Escapes text before putting it into HTML, so a part name can never inject HTML or scripts. */
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const $ = (id) => document.getElementById(id);

function showMessage(text, type = "error") {
  const box = $("message");
  box.textContent = text;
  box.className = `message ${type}`;
  clearTimeout(showMessage.timer);
  showMessage.timer = setTimeout(() => box.classList.add("hidden"), 4000);
}

// ---------- app state ----------

const state = {
  products: [], // [{ id, name, totalCost, ... }]
  parts: [], // every part
  cost: null, // cost breakdown of the selected product
};

// ---------- tabs ----------

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === btn));
    $("tab-cost").classList.toggle("hidden", btn.dataset.tab !== "cost");
    $("tab-parts").classList.toggle("hidden", btn.dataset.tab !== "parts");
    if (btn.dataset.tab === "parts") loadParts();
  });
});

// ---------- tab 1: cost ----------

async function loadProducts() {
  state.products = await api("GET", "/api/products");
  const select = $("product-select");
  const previous = select.value;
  select.innerHTML = state.products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
  if (state.products.some((p) => p.id === previous)) select.value = previous;
}

async function loadSettings() {
  const s = await api("GET", "/api/settings");
  $("labour-rate").value = s.labourRatePerHour;
  $("overhead-pct").value = s.overheadPct;
}

async function loadCost() {
  const id = $("product-select").value;
  if (!id) return;
  state.cost = await api("GET", `/api/products/${encodeURIComponent(id)}/cost`);
  if (state.parts.length === 0) state.parts = await api("GET", "/api/parts");
  renderSummary();
  renderSplit();
  renderBom();
  resetSimulation();
}

function renderSummary() {
  const c = state.cost;
  const marginClass = c.margin === null ? "" : c.margin >= 0 ? "good" : "bad";
  const cards = [
    ["Material", inr(c.materialCost)],
    ["Labour", inr(c.labourCost)],
    [`Overhead (${c.settings.overheadPct}%)`, inr(c.overheadCost)],
    ["Total cost", inr(c.totalCost)],
    ["Selling price", inr(c.sellingPrice)],
    ["Margin", c.margin === null ? "–" : `${inr(c.margin)} (${c.marginPct}%)`, marginClass],
  ];
  $("summary").innerHTML = cards
    .map(([label, value, cls = ""]) => `<div class="stat"><div class="label">${label}</div><div class="value ${cls}">${value}</div></div>`)
    .join("");
}

function renderSplit() {
  const c = state.cost;
  const parts = [
    ["material", c.materialCost],
    ["labour", c.labourCost],
    ["overhead", c.overheadCost],
  ];
  $("split-bar").innerHTML = parts
    .map(([cls, v]) => {
      const pct = c.totalCost > 0 ? (v / c.totalCost) * 100 : 0;
      return `<div class="${cls}" style="width:${pct}%" title="${cls}: ${inr(v)}">${pct >= 8 ? pct.toFixed(1) + "%" : ""}</div>`;
    })
    .join("");
}

function renderBom() {
  $("bom-body").innerHTML = state.cost.lines
    .map(
      (l) => `
      <tr class="level-${l.level} ${l.kind}">
        <td><span class="indent" style="width:${l.level * 18}px"></span>${esc(l.partId)}</td>
        <td>${esc(l.name)}</td>
        <td class="num">${l.totalQty}</td>
        <td class="num">${l.kind === "purchased" ? inr(l.unitMaterialCost) : "–"}</td>
        <td class="num">${l.materialCost ? inr(l.materialCost) : "–"}</td>
        <td class="num">${l.labourCost ? inr(l.labourCost) : "–"}</td>
      </tr>`
    )
    .join("");
}

$("product-select").addEventListener("change", () => loadCost().catch((e) => showMessage(e.message)));

$("save-settings").addEventListener("click", async () => {
  try {
    await api("PATCH", "/api/settings", {
      labourRatePerHour: Number($("labour-rate").value),
      overheadPct: Number($("overhead-pct").value),
    });
    await loadProducts();
    await loadCost();
    showMessage("Rates saved", "success");
  } catch (e) {
    showMessage(e.message);
  }
});

// ---------- tab 1: what-if simulation ----------

/** The purchased parts used in the selected product (only these affect its cost). */
function purchasedPartsInProduct() {
  const seen = new Map();
  for (const l of state.cost.lines) if (l.kind === "purchased") seen.set(l.partId, l);
  return [...seen.values()];
}

/** Every parent > child BOM line in the selected product, worked out from each line's path. */
function bomLinesInProduct() {
  const seen = new Map();
  for (const l of state.cost.lines) {
    const ids = l.path.split(" > ");
    if (ids.length < 2) continue;
    const parentId = ids[ids.length - 2];
    seen.set(`${parentId}>${l.partId}`, { parentId, childId: l.partId });
  }
  return [...seen.values()];
}

function addPriceRow() {
  const options = purchasedPartsInProduct()
    .map((p) => `<option value="${esc(p.partId)}" data-price="${p.unitMaterialCost}">${esc(p.partId)} (now ${inr(p.unitMaterialCost)})</option>`)
    .join("");
  const row = document.createElement("div");
  row.className = "change-row";
  row.innerHTML = `<select>${options}</select><input type="number" min="0" step="0.01" placeholder="new ₹" /><button class="remove" title="Remove">✕</button>`;
  row.querySelector(".remove").addEventListener("click", () => row.remove());
  $("price-rows").appendChild(row);
}

async function addQtyRow() {
  const lines = bomLinesInProduct();
  const row = document.createElement("div");
  row.className = "change-row";
  row.innerHTML = `<select>${lines
    .map((l) => `<option value="${esc(l.parentId)}|${esc(l.childId)}">${esc(l.parentId)} › ${esc(l.childId)}</option>`)
    .join("")}</select><input type="number" min="0.001" step="0.001" placeholder="new qty" /><button class="remove" title="Remove">✕</button>`;
  row.querySelector(".remove").addEventListener("click", () => row.remove());
  $("qty-rows").appendChild(row);
}

function resetSimulation() {
  $("price-rows").innerHTML = "";
  $("qty-rows").innerHTML = "";
  ["sim-labour", "sim-overhead", "sim-price"].forEach((id) => ($(id).value = ""));
  $("sim-result").classList.add("hidden");
}

/** Reads the what-if form into the JSON body the /simulate endpoint expects. */
function buildScenario() {
  const scenario = {};
  const materialCosts = [...$("price-rows").children]
    .map((row) => ({ partId: row.querySelector("select").value, value: row.querySelector("input").value }))
    .filter((r) => r.value !== "")
    .map((r) => ({ partId: r.partId, materialCost: Number(r.value) }));
  const quantities = [...$("qty-rows").children]
    .map((row) => ({ key: row.querySelector("select").value, value: row.querySelector("input").value }))
    .filter((r) => r.value !== "")
    .map((r) => {
      const [parentId, childId] = r.key.split("|");
      return { parentId, childId, quantity: Number(r.value) };
    });
  if (materialCosts.length) scenario.materialCosts = materialCosts;
  if (quantities.length) scenario.quantities = quantities;
  if ($("sim-labour").value !== "") scenario.labourRatePerHour = Number($("sim-labour").value);
  if ($("sim-overhead").value !== "") scenario.overheadPct = Number($("sim-overhead").value);
  if ($("sim-price").value !== "") scenario.sellingPrice = Number($("sim-price").value);
  return scenario;
}

async function runSimulation() {
  const scenario = buildScenario();
  if (Object.keys(scenario).length === 0) {
    showMessage("Add at least one change to simulate");
    return;
  }
  const id = $("product-select").value;
  const result = await api("POST", `/api/products/${encodeURIComponent(id)}/simulate`, scenario);
  renderSimulation(result);
}

function renderSimulation({ baseline: b, scenario: s, difference: d }) {
  const change = (v, higherIsBad = true) => {
    if (v === null || v === 0) return `<span>${v === 0 ? "₹0.00" : "–"}</span>`;
    const bad = higherIsBad ? v > 0 : v < 0;
    return `<span class="${bad ? "up" : "down"}">${v > 0 ? "+" : ""}${inr(v)}</span>`;
  };
  const rows = [
    ["Material", b.materialCost, s.materialCost, change(d.materialCost)],
    ["Labour", b.labourCost, s.labourCost, change(d.labourCost)],
    ["Overhead", b.overheadCost, s.overheadCost, change(d.overheadCost)],
    ["Total cost", b.totalCost, s.totalCost, change(d.totalCost)],
    ["Selling price", b.sellingPrice, s.sellingPrice, change(s.sellingPrice === null ? null : s.sellingPrice - b.sellingPrice, false)],
    ["Margin", b.margin, s.margin, change(d.margin, false)],
  ];
  $("sim-body").innerHTML = rows
    .map(([name, cur, sc, ch]) => `<tr><td>${name}</td><td class="num">${inr(cur)}</td><td class="num">${inr(sc)}</td><td class="num">${ch}</td></tr>`)
    .join("");
  $("sim-body").innerHTML += `<tr><td>Margin %</td><td class="num">${b.marginPct ?? "–"}%</td><td class="num">${s.marginPct ?? "–"}%</td><td></td></tr>`;

  // Grouped bar chart: current (grey) vs scenario (blue) for each cost element.
  const groups = [
    ["Material", b.materialCost, s.materialCost],
    ["Labour", b.labourCost, s.labourCost],
    ["Overhead", b.overheadCost, s.overheadCost],
    ["Total", b.totalCost, s.totalCost],
  ];
  const max = Math.max(...groups.flatMap(([, x, y]) => [x, y]), 1);
  $("sim-chart").innerHTML = groups
    .map(
      ([name, x, y]) => `
      <div class="bar-group">
        <div class="name">${name}</div>
        <div class="bars">
          <div class="bar current" style="width:${(x / max) * 100}%">${inr(x)}</div>
          <div class="bar scenario" style="width:${(y / max) * 100}%">${inr(y)}</div>
        </div>
      </div>`
    )
    .join("") + `<div class="legend"><span><i class="sw" style="background:#9ca3af"></i>Current</span><span><i class="sw" style="background:var(--primary)"></i>Scenario</span></div>`;
  $("sim-result").classList.remove("hidden");
}

$("add-price-row").addEventListener("click", addPriceRow);
$("add-qty-row").addEventListener("click", addQtyRow);
$("run-sim").addEventListener("click", () => runSimulation().catch((e) => showMessage(e.message)));

// ---------- tab 2: parts & BOM ----------

async function loadParts() {
  try {
    state.parts = await api("GET", "/api/parts");
    renderParts();
    renderBomSelects();
  } catch (e) {
    showMessage(e.message);
  }
}

function renderParts() {
  $("parts-body").innerHTML = state.parts
    .map(
      (p) => `
      <tr data-id="${esc(p.id)}">
        <td>${esc(p.id)}</td>
        <td>${esc(p.name)}</td>
        <td>${p.kind}</td>
        <td class="num">${p.kind === "purchased" ? `<input data-field="materialCost" type="number" min="0" step="0.01" value="${p.materialCost}">` : "from BOM"}</td>
        <td class="num"><input data-field="labourMinutes" type="number" min="0" step="0.5" value="${p.labourMinutes}"></td>
        <td class="num">${p.kind === "assembly" ? `<input data-field="sellingPrice" type="number" min="0" step="1" value="${p.sellingPrice ?? ""}" placeholder="none">` : "–"}</td>
        <td><button class="secondary small save-part">Save</button></td>
      </tr>`
    )
    .join("");

  document.querySelectorAll(".save-part").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const row = btn.closest("tr");
      const body = {};
      row.querySelectorAll("input[data-field]").forEach((input) => {
        body[input.dataset.field] = input.value === "" ? null : Number(input.value);
      });
      if (body.materialCost === null) delete body.materialCost;
      if (body.labourMinutes === null) delete body.labourMinutes;
      try {
        await api("PATCH", `/api/parts/${encodeURIComponent(row.dataset.id)}`, body);
        showMessage(`${row.dataset.id} saved`, "success");
        await refreshAfterChange();
      } catch (e) {
        showMessage(e.message);
      }
    })
  );
}

function renderBomSelects() {
  const assemblies = state.parts.filter((p) => p.kind === "assembly");
  $("bom-parent").innerHTML = assemblies.map((p) => `<option value="${esc(p.id)}">${esc(p.id)} – ${esc(p.name)}</option>`).join("");
  $("bom-child").innerHTML = state.parts.map((p) => `<option value="${esc(p.id)}">${esc(p.id)} – ${esc(p.name)}</option>`).join("");
}

$("add-part-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api("POST", "/api/parts", {
      id: f.get("id"),
      name: f.get("name"),
      kind: f.get("kind"),
      materialCost: Number(f.get("materialCost")),
      labourMinutes: Number(f.get("labourMinutes")),
    });
    e.target.reset();
    showMessage("Part added", "success");
    await refreshAfterChange();
  } catch (err) {
    showMessage(err.message);
  }
});

$("add-bom-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api("POST", "/api/bom", { parentId: f.get("parentId"), childId: f.get("childId"), quantity: Number(f.get("quantity")) });
    showMessage("BOM line added", "success");
    await refreshAfterChange();
  } catch (err) {
    showMessage(err.message);
  }
});

/** After saving a change, reload everything that depends on it. */
async function refreshAfterChange() {
  await loadParts();
  await loadProducts();
  await loadCost();
}

// ---------- start ----------

(async function start() {
  try {
    await loadSettings();
    await loadProducts();
    await loadCost();
  } catch (e) {
    showMessage(e.message);
  }
})();
