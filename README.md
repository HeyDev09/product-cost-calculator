# Product Cost Calculator & Simulator

A full-stack web app that calculates the cost of a manufactured product from its
**multi-level Bill of Materials (BOM)** and lets you run **what-if simulations**
("what happens to cost and margin if the tilt mechanism gets 15% more expensive?").

**Stack:** Node.js · TypeScript · Express 5 · SQLite (via sql.js) · HTML/CSS/JavaScript

![Cost and simulation screen](docs/screenshot-cost.png)

## Features

- **Cost roll-up**: material, labour and overhead for one unit of a product, rolled up
  through every level of its BOM with a **recursive SQL query** (recursive CTE).
- **Shared parts counted correctly**: a part used in several sub-assemblies (the M6 screw
  is used in four places on the chair) is counted on every path.
- **What-if simulation**: change material prices, BOM quantities, labour rate, overhead %
  or selling price and compare cost and margin side by side. The changes run inside a
  database transaction that is **rolled back**, so the real data never changes.
- **Parts & BOM editor**: edit prices and labour times, add parts, add BOM lines.
  Adding a line that would create a loop (A contains B contains A) is rejected.
- **REST API** with input validation and clear JSON errors (400 / 404 / 409).
- **Automated tests** (Node's built-in test runner) checking results against hand calculations.

## How the cost is calculated

For one unit of a product:

| Element  | Formula |
|----------|---------|
| Material | Σ (total quantity of each purchased part × its unit price) |
| Labour   | Σ (total quantity of each part × its labour minutes ÷ 60 × labour rate per hour) |
| Overhead | overhead % × (material + labour) |
| Total    | material + labour + overhead |
| Margin   | selling price − total cost (and as % of selling price) |

*Total quantity* means quantities multiplied down the tree: the chair needs 2 armrests and
each armrest needs 4 screws, so the armrests need 2 × 4 = 8 screws.

Example (sample data, office chair): material ₹3,695 + labour ₹300 + overhead ₹599.25
= **₹4,594.25** total cost; selling price ₹6,500 → margin **₹1,905.75 (29.32%)**.

## Run it

Needs **Node.js 18 or newer** (check with `node -v`).

```bash
npm install        # download the libraries (once)
npm run build      # compile TypeScript (src/) to JavaScript (dist/)
npm start          # start the server
```

Open **http://localhost:3000**. On Windows you can double-click `setup.bat` once and then `run.bat`.

Other commands:

```bash
npm run dev        # development mode: restarts automatically when you edit a .ts file
npm test           # run the automated tests
npm run reset-db   # delete the database; sample data is re-created on next start
```

## Project structure

```
product-cost-calculator/
├── src/
│   ├── server.ts          # Express app: middleware, routes, error handler, starts the server
│   ├── db.ts              # opens SQLite, creates tables, query helpers, transactions
│   ├── seed.ts            # sample data (office chair and study table)
│   ├── costing.ts         # calculation engine: recursive CTE roll-up, simulation, loop check
│   ├── validation.ts      # input checks and HttpError
│   ├── types.ts           # TypeScript interfaces (Part, BomItem, CostBreakdown, ...)
│   ├── resetDb.ts         # deletes the database file
│   └── routes/
│       ├── parts.ts       # /api/parts
│       ├── bom.ts         # /api/bom
│       ├── products.ts    # /api/products (cost + simulate)
│       └── settings.ts    # /api/settings
├── public/                # frontend served by Express
│   ├── index.html
│   ├── styles.css
│   └── app.js             # calls the API with fetch() and builds the page
├── tests/costing.test.ts  # automated tests
├── postman_collection.json
├── data/                  # costing.sqlite is created here on first start
├── package.json
└── tsconfig.json
```

## API

| Method | Endpoint | What it does |
|--------|----------|--------------|
| GET | `/api/health` | Health check |
| GET | `/api/products` | Products with total cost and margin |
| GET | `/api/products/:id/cost` | Full cost breakdown with every BOM line |
| POST | `/api/products/:id/simulate` | What-if: baseline vs scenario (nothing saved) |
| GET | `/api/parts` (`?kind=purchased`) | List parts |
| GET | `/api/parts/:id` | One part |
| POST | `/api/parts` | Create a part |
| PATCH | `/api/parts/:id` | Update price, labour minutes, selling price, name |
| DELETE | `/api/parts/:id` | Delete (refused while used in a BOM) |
| GET | `/api/bom/:parentId` | Direct children of an assembly |
| POST | `/api/bom` | Add a BOM line (loops rejected) |
| PATCH | `/api/bom/:parentId/:childId` | Change a quantity |
| DELETE | `/api/bom/:parentId/:childId` | Remove a BOM line |
| GET / PATCH | `/api/settings` | Labour rate and overhead % |

Example simulation request:

```bash
curl -X POST http://localhost:3000/api/products/CHAIR/simulate \
  -H "Content-Type: application/json" \
  -d '{"materialCosts":[{"partId":"MECH","materialCost":900}],"labourRatePerHour":350}'
```

Import `postman_collection.json` into Postman to try every endpoint.
