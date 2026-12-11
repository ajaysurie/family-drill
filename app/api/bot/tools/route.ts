import { botTools } from "../../../../lib/bot-tools";
export const dynamic = "force-static";
// The same hints MCP clients get as annotations, so HTTPS-only assistants can also tell which calls send email or change data.
export function GET() { return Response.json({ tools: botTools.map(({ name, title, description, inputSchema, readOnly, destructive, idempotent, openWorld }) => ({ name, title, description, inputSchema, readOnly, destructive: !readOnly && Boolean(destructive), idempotent: readOnly || Boolean(idempotent), openWorld: Boolean(openWorld), call: `POST /api/bot/tools/${name}` })) }); }
