import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { config } from "../config.js";
import * as schema from "./schema.js";

export const sqlClient = postgres(config.DATABASE_URL, {
  max: 10,
  // Silence "NOTICE" messages such as "extension already exists".
  onnotice: () => {},
});

export const db = drizzle(sqlClient, { schema });
export type Db = typeof db;
export { schema };
