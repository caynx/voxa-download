// Netlify deploy script for the Voxa download site.
// Usage: bun netlify/deploy.mjs <token-file>
// Creates (or reuses) the site "voxa-download" and deploys the files in netlify/.
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const SITE_NAME = process.env.SITE_NAME || "voxa-download";
const API = "https://api.netlify.com/api/v1";
const dir = import.meta.dir;

const tokenFile = process.argv[2];
if (!tokenFile) {
  console.error("Token file is required. Usage: bun netlify/deploy.mjs <token-file>");
  process.exit(1);
}
const token = readFileSync(tokenFile, "utf8").trim();
if (!token) {
  console.error("Token file is empty.");
  process.exit(1);
}

const names = ["index.html", "favicon.ico", "_headers", "_redirects"];
const body = new Map();
const digests = {};
for (const name of names) {
  if (!existsSync(join(dir, name))) continue;
  const data = readFileSync(join(dir, name));
  body.set(name, data);
  digests["/" + name] = createHash("sha1").update(data).digest("hex");
}

async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    throw new Error(`${opts.method || "GET"} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
  }
  return json;
}

// 1. Find or create the site.
let site = null;
const mine = await api("/sites?per_page=100");
for (const s of mine || []) {
  if (s.name === SITE_NAME) { site = s; break; }
}
if (!site) {
  try {
    site = await api("/sites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: SITE_NAME }),
    });
  } catch (err) {
    console.error("Could not create site with name", SITE_NAME, "-", err.message);
    process.exit(1);
  }
}
console.log("Site:", site.name, site.url, site.id);

// 2. Create a production deploy with file digests.
let deploy = await api(`/sites/${site.id}/deploys`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ draft: false, files: digests }),
});
console.log("Deploy:", deploy.id, deploy.state);
console.log("Required:", JSON.stringify(deploy.required || []));

// 3. Upload files. Netlify lists the SHA-1 digests it still needs.
const required = new Set(deploy.required && deploy.required.length ? deploy.required : []);
for (const name of names) {
  const data = body.get(name);
  if (!data) continue;
  if (required.size && !required.has(digests["/" + name])) continue;
  let ok = false;
  for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
    try {
      await api(`/deploys/${deploy.id}/files/${encodeURIComponent(name)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: data,
      });
      console.log("Uploaded:", name, `(${data.length} bytes)`);
      ok = true;
    } catch (err) {
      console.error(`Upload ${name} attempt ${attempt} failed:`, err.message);
    }
  }
  if (!ok) process.exit(1);
}

// 4. Poll until ready.
for (let i = 0; i < 80; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  deploy = await api(`/deploys/${deploy.id}`);
  if (deploy.state === "ready") {
    console.log("State: ready");
    break;
  }
  if (deploy.state === "error") {
    console.error("Deploy failed:", deploy.error_message || "unknown error");
    process.exit(1);
  }
  if (i % 5 === 0) console.log("State:", deploy.state);
}
if (deploy.state !== "ready") {
  console.error("Deploy did not become ready in time. Last state:", deploy.state);
  process.exit(1);
}

console.log("Live URL:", deploy.ssl_url || deploy.url);
console.log("Site URL:", site.url);
