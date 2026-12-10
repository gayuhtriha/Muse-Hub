import { type EdgeExecutionContext } from "../../../src/edge/museEdgeCore";
import { handleVerifyPinPost } from "../../../src/edge/museAuthAndSync";

export async function onRequestPost(ctx: EdgeExecutionContext): Promise<Response> {
  return handleVerifyPinPost(ctx);
}
