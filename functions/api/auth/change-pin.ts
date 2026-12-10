import { type EdgeExecutionContext } from "../../../src/edge/museEdgeCore";
import { handleChangeOrRemovePinPost } from "../../../src/edge/museAuthAndSync";

export async function onRequestPost(ctx: EdgeExecutionContext): Promise<Response> {
  return handleChangeOrRemovePinPost(ctx);
}
