import {
  type EdgeExecutionContext,
  jsonResponse,
} from "../../src/edge/museEdgeCore";

export async function onRequestGet(ctx: EdgeExecutionContext): Promise<Response> {
  return jsonResponse({
    ok: true,
    service: "musehub-studio-edge",
    runtime: "cloudflare-pages",
    kvBound: Boolean(ctx.env?.MUSEHUB_KV),
    geminiConfigured: Boolean(
      ctx.env?.GEMINI_API_KEY &&
        ctx.env.GEMINI_API_KEY.trim() !== "" &&
        ctx.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY"
    ),
  });
}
