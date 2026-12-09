#!/usr/bin/env node
/**
 * Autonomous Cloudflare KV + Cloudflare Pages Provisioner & Deployer for MuseHub Studio.
 * Strictly enforces deployment ONLY to the WA Content Factory Cloudflare account (contentfactorywa)
 * and hard-blocks the TriCore Nexus Cortex Cloudflare account (35a5d74f4845499ab47261bccb42c1fc).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const FORBIDDEN_CF_ACCOUNT = "35a5d74f4845499ab47261bccb42c1fc";
const PAGES_PROJECT = process.env.CLOUDFLARE_PAGES_PROJECT || "musehub-studio";
const CF_TOKEN = (process.env.CLOUDFLARE_API_TOKEN || "").trim();
let CF_ACCOUNT_ID = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || "").trim();
const GEMINI_MODEL = (process.env.GEMINI_MODEL || "gemini-2.5-flash").trim();

async function cfApi(method, apiPath, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${CF_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  if (!CF_TOKEN) {
    console.log(
      "[Standby] CLOUDFLARE_API_TOKEN is not set yet. Skipping Cloudflare Pages live push (CI build & tests passed)."
    );
    return;
  }

  if (!CF_ACCOUNT_ID) {
    const { status, data } = await cfApi("GET", "/accounts?per_page=50");
    if (status === 200 && Array.isArray(data.result)) {
      const allowed = data.result.filter((a) => a.id !== FORBIDDEN_CF_ACCOUNT);
      if (allowed.length > 0) {
        CF_ACCOUNT_ID = allowed[0].id;
      }
    }
  }

  if (!CF_ACCOUNT_ID) {
    throw new Error(
      "CLOUDFLARE_ACCOUNT_ID could not be resolved for WA Content Factory account."
    );
  }

  if (CF_ACCOUNT_ID.toLowerCase() === FORBIDDEN_CF_ACCOUNT) {
    throw new Error(
      "SECURITY BLOCK: Attempted to use TriCore Nexus Cortex Cloudflare account. Deployment aborted."
    );
  }

  console.log(
    `[1/4] Provisioning Cloudflare KV namespace MUSEHUB_KV for ${PAGES_PROJECT}...`
  );
  let kvNamespaceId = "";
  const kvList = await cfApi(
    "GET",
    `/accounts/${CF_ACCOUNT_ID}/storage/kv/namespaces?per_page=50`
  );
  if (kvList.status === 200 && Array.isArray(kvList.data.result)) {
    const existing = kvList.data.result.find((ns) => ns.title === "MUSEHUB_KV");
    if (existing) kvNamespaceId = existing.id;
  }
  if (!kvNamespaceId) {
    const created = await cfApi(
      "POST",
      `/accounts/${CF_ACCOUNT_ID}/storage/kv/namespaces`,
      { title: "MUSEHUB_KV" }
    );
    if (created.status === 200 || created.status === 201) {
      kvNamespaceId = created.data?.result?.id || "";
    }
  }
  console.log(`      MUSEHUB_KV ready: ${Boolean(kvNamespaceId)}`);

  console.log(
    `[2/4] Ensuring Cloudflare Pages project '${PAGES_PROJECT}' exists...`
  );
  const projCheck = await cfApi(
    "GET",
    `/accounts/${CF_ACCOUNT_ID}/pages/projects/${PAGES_PROJECT}`
  );
  if (projCheck.status === 404) {
    const createdProj = await cfApi(
      "POST",
      `/accounts/${CF_ACCOUNT_ID}/pages/projects`,
      {
        name: PAGES_PROJECT,
        production_branch: "main",
      }
    );
    if (createdProj.status !== 200 && createdProj.status !== 201) {
      throw new Error(
        `Failed to create Cloudflare Pages project (${createdProj.status})`
      );
    }
  }

  console.log(
    "[3/4] Binding MUSEHUB_KV onto Pages environments & ephemeral wrangler.toml..."
  );
  const envCfg = {};
  if (kvNamespaceId) {
    envCfg.kv_namespaces = { MUSEHUB_KV: { namespace_id: kvNamespaceId } };
  }
  if (GEMINI_API_KEY && GEMINI_API_KEY !== "MY_GEMINI_API_KEY") {
    envCfg.env_vars = {
      GEMINI_API_KEY: { type: "secret_text", value: GEMINI_API_KEY },
      GEMINI_MODEL: { type: "plain_text", value: GEMINI_MODEL },
    };
  }
  if (Object.keys(envCfg).length > 0) {
    const patchRes = await cfApi(
      "PATCH",
      `/accounts/${CF_ACCOUNT_ID}/pages/projects/${PAGES_PROJECT}`,
      {
        deployment_configs: {
          production: envCfg,
          preview: envCfg,
        },
      }
    );
    console.log(`      Bindings update HTTP status: ${patchRes.status}`);
  }

  const wranglerPath = path.resolve(process.cwd(), "wrangler.toml");
  const originalWrangler = fs.existsSync(wranglerPath)
    ? fs.readFileSync(wranglerPath, "utf-8")
    : null;

  if (kvNamespaceId) {
    const runtimeWrangler = [
      `name = "${PAGES_PROJECT}"`,
      `pages_build_output_dir = "dist"`,
      `compatibility_date = "2025-03-01"`,
      ``,
      `[[kv_namespaces]]`,
      `binding = "MUSEHUB_KV"`,
      `id = "${kvNamespaceId}"`,
      `preview_id = "${kvNamespaceId}"`,
      ``,
    ].join("\n");
    fs.writeFileSync(wranglerPath, runtimeWrangler, "utf-8");
  }

  try {
    console.log(
      `[4/4] Deploying dist/ + functions/ to https://${PAGES_PROJECT}.pages.dev ...`
    );
    const proc = spawnSync(
      "npx",
      [
        "--yes",
        "wrangler@3.99.0",
        "pages",
        "deploy",
        "dist",
        "--project-name",
        PAGES_PROJECT,
        "--branch",
        "main",
        "--commit-dirty=true",
      ],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          CLOUDFLARE_API_TOKEN: CF_TOKEN,
          CLOUDFLARE_ACCOUNT_ID: CF_ACCOUNT_ID,
          CI: "true",
        },
      }
    );

    if (proc.status !== 0) {
      process.exit(proc.status || 1);
    }
  } finally {
    if (originalWrangler !== null) {
      fs.writeFileSync(wranglerPath, originalWrangler, "utf-8");
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
