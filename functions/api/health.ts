import {
  type EdgeExecutionContext,
  jsonResponse,
} from "../../src/edge/museEdgeCore";
import { loadPinConfig } from "../../src/edge/museAuthAndSync";

export async function onRequestGet(ctx: EdgeExecutionContext): Promise<Response> {
  const pinCfg = await loadPinConfig(ctx.env);
  return jsonResponse({
    ok: true,
    version: "5.3.0",
    uiEdition: "apple-liquid-glass",
    themes: ["light", "dark"],
    service: "musehub-studio-edge",
    runtime: "cloudflare-pages",
    kvBound: Boolean(ctx.env?.MUSEHUB_KV),
    pinProtected: Boolean(pinCfg),
    pwaEnabled: true,
    geminiConfigured: Boolean(
      ctx.env?.GEMINI_API_KEY &&
        ctx.env.GEMINI_API_KEY.trim() !== "" &&
        ctx.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY"
    ),
  });
}
