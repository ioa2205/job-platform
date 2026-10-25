/** Exports the actual registered HTTP schema without migrations, workers or a database connection. */
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { buildServer } from "../http/server.js";
const path = resolve(process.argv[2] ?? "../tmp/candidate-first-next/openapi.json");
const app = await buildServer();
await app.ready();
await mkdir(dirname(path), { recursive: true });
await writeFile(path, JSON.stringify(app.swagger(), null, 2));
await app.close();
console.log(`Exported registered OpenAPI schema to ${path}`);
