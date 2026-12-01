import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const source = new URL("../prototype/memory-forest-v0.1/", import.meta.url);
const destination = new URL("../public/forest-preview/", import.meta.url);

mkdirSync(destination, { recursive: true });
cpSync(new URL("src/", source), new URL("src/", destination), { recursive: true });

const prototype = readFileSync(new URL("index.html", source), "utf8");
const embedded = prototype.replace(
  "</head>",
  '<link rel="stylesheet" href="/forest-frame.css">\n</head>',
);
writeFileSync(new URL("index.html", destination), embedded);
