import {
  type EdgeExecutionContext,
  handleMuseContainerGatewayEdge,
} from "../../src/edge/museEdgeCore";
import { requireEdgeAuth } from "../../src/edge/museAuthAndSync";

export async function onRequest(ctx: EdgeExecutionContext): Promise<Response> {
  const denied = await requireEdgeAuth(ctx, "html");
  if (denied) return denied;
  return handleMuseContainerGatewayEdge(ctx);
}
