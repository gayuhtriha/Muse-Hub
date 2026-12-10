import { type EdgeExecutionContext } from "../../../src/edge/museEdgeCore";
import { handleSetupFirstPinPost } from "../../../src/edge/museAuthAndSync";

export async function onRequestPost(ctx: EdgeExecutionContext): Promise<Response> {
  return handleSetupFirstPinPost(ctx);
}
