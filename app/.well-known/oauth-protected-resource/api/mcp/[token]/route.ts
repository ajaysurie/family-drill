import { appBaseUrl } from "../../../../../../lib/email-assets";
import { corsHeaders, protectedResourceMetadata } from "../../../../../../lib/oauth";

// RFC 9728 section 3.3: the metadata for /api/mcp/<code> must name that same URL as its resource.
// It holds nothing secret; it only tells a client where to sign in.
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const metadata = protectedResourceMetadata(appBaseUrl());
  return Response.json({ ...metadata, resource: `${metadata.resource}/${encodeURIComponent((await params).token)}` }, { headers: { ...corsHeaders, "Cache-Control": "no-store" } });
}
export const OPTIONS = () => new Response(null, { status: 204, headers: corsHeaders });
