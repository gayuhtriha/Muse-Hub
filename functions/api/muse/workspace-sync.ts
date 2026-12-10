import { type EdgeExecutionContext } from "../../../src/edge/museEdgeCore";
import {
  handleCloudWorkspaceSyncGet,
  handleCloudWorkspaceSyncPost,
} from "../../../src/edge/museAuthAndSync";

export async function onRequestGet(ctx: EdgeExecutionContext): Promise<Response> {
  return handleCloudWorkspaceSyncGet(ctx);
}

export async function onRequestPost(ctx: EdgeExecutionContext): Promise<Response> {
  return handleCloudWorkspaceSyncPost(ctx);
}
