import { type EdgeExecutionContext } from "../../../src/edge/museEdgeCore";
import { handleLogoutPinPost } from "../../../src/edge/museAuthAndSync";

export async function onRequestPost(ctx: EdgeExecutionContext): Promise<Response> {
  return handleLogoutPinPost(ctx);
}
