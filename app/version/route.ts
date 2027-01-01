import { BUILD } from "@/lib/update";

// Built once per deployment, so it always names the version that is live.
export const dynamic = "force-static";

export function GET() {
  return Response.json({ build: BUILD });
}
