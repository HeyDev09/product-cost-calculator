// Deletes the saved database so the next start re-creates it with the sample data.
// Run with: npm run reset-db
import fs from "node:fs";
import path from "node:path";

const dbFile = path.join(__dirname, "..", "data", "costing.sqlite");
if (fs.existsSync(dbFile)) {
  fs.unlinkSync(dbFile);
  console.log("Database deleted. It will be re-created with sample data on the next start.");
} else {
  console.log("No database file found; nothing to reset.");
}
