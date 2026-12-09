import {
  type EdgeExecutionContext,
  handleMuseContainerGatewayEdge,
} from "../../src/edge/museEdgeCore";

export async function onRequest(ctx: EdgeExecutionContext): Promise<Response> {
  return handleMuseContainerGatewayEdge(ctx);
}
