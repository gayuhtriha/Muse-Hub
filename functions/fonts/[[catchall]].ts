import {
  type EdgeExecutionContext,
  handleMuseStaticAssetEdge,
} from "../../src/edge/museEdgeCore";

export async function onRequest(ctx: EdgeExecutionContext): Promise<Response> {
  return handleMuseStaticAssetEdge(ctx.request, ctx.waitUntil);
}
