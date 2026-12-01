import { cpSync, rmSync } from "node:fs";

const project = new URL("../", import.meta.url);
const runtime = new URL(".next/standalone/", project);

// Next traces the server, while browsers also need the public and build assets.
cpSync(new URL("public/", project), new URL("public/", runtime), { recursive: true });
cpSync(new URL(".next/static/", project), new URL(".next/static/", runtime), { recursive: true });

// Standalone can copy these configuration files even when they are Git-ignored.
for (const filename of [".env", ".env.production"]) {
  rmSync(new URL(filename, runtime), { force: true });
}
