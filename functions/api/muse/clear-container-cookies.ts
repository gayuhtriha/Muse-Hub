import { isValidContainerId } from "../../../src/utils/museBrowserLogic";
import {
  type EdgeExecutionContext,
  buildClearContainerJarMirrorCookieHeader,
  clearContainerCookieJar,
  jsonResponse,
} from "../../../src/edge/museEdgeCore";
import { requireEdgeAuth } from "../../../src/edge/museAuthAndSync";

export async function onRequestPost(ctx: EdgeExecutionContext): Promise<Response> {
  if (ctx.request.headers.get("x-requested-with") !== "MuseHub") {
    return jsonResponse(
      { error: "Header keamanan permintaan tidak valid." },
      403
    );
  }
  const denied = await requireEdgeAuth(ctx, "json");
  if (denied) return denied;

  let body: { containerId?: string } = {};
  try {
    body = (await ctx.request.json()) as { containerId?: string };
  } catch {
    return jsonResponse({ error: "Payload JSON tidak valid." }, 400);
  }
  const containerId = String(body.containerId ?? "");
  if (!containerId || !isValidContainerId(containerId)) {
    return jsonResponse({ error: "ID kontainer tidak valid." }, 400);
  }
  await clearContainerCookieJar(ctx.env, containerId);
  return jsonResponse(
    { ok: true, containerId, cookieCount: 0 },
    200,
    {
      "Set-Cookie": buildClearContainerJarMirrorCookieHeader(
        ctx.request,
        containerId
      ),
    }
  );
}
