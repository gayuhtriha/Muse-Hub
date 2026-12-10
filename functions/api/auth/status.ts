import { type EdgeExecutionContext } from "../../../src/edge/museEdgeCore";
import { handleAuthStatusGet } from "../../../src/edge/museAuthAndSync";

export async function onRequestGet(ctx: EdgeExecutionContext): Promise<Response> {
  return handleAuthStatusGet(ctx);
}
