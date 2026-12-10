import { isValidContainerId } from "../../../src/utils/museBrowserLogic";
import {
  type EdgeExecutionContext,
  jsonResponse,
  loadContainerCookieJar,
} from "../../../src/edge/museEdgeCore";
import { requireEdgeAuth } from "../../../src/edge/museAuthAndSync";

export async function onRequestGet(ctx: EdgeExecutionContext): Promise<Response> {
  const denied = await requireEdgeAuth(ctx, "json");
  if (denied) return denied;

  const url = new URL(ctx.request.url);
  const containerId = String(url.searchParams.get("containerId") ?? "");
  if (!isValidContainerId(containerId)) {
    return jsonResponse({ error: "ID kontainer tidak valid." }, 400);
  }
  const jar = await loadContainerCookieJar(ctx.env, containerId);
  return jsonResponse({
    containerId,
    cookieCount: Object.keys(jar).length,
  });
}
