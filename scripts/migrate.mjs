import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";

if (!process.env.DATABASE_URL) throw new Error("Falta DATABASE_URL en .env");
const sql = neon(process.env.DATABASE_URL);
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
for (const statement of schema.split(";").map((s) => s.trim()).filter(Boolean)) await sql.query(statement);
console.log("Base al día.");
