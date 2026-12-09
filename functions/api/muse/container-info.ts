import { isValidContainerId } from "../../../src/utils/museBrowserLogic";
import {
  type EdgeExecutionContext,
  jsonResponse,
  loadContainerCookieJar,
} from "../../../src/edge/museEdgeCore";

export async function onRequestGet(ctx: EdgeExecutionContext): Promise<Response> {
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
