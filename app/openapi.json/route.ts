import { botTools } from "../../lib/bot-tools";
import { appBaseUrl } from "../../lib/email-assets";

export const dynamic = "force-static";
const error = (description: string) => ({ description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } });

export function GET() {
  const paths = Object.fromEntries(botTools.map((tool) => [`/api/bot/tools/${tool.name}`, { post: {
    operationId: tool.name, summary: tool.title, description: tool.description,
    "x-read-only": tool.readOnly, "x-destructive": !tool.readOnly && Boolean(tool.destructive),
    requestBody: { required: false, content: { "application/json": { schema: tool.inputSchema } } },
    responses: {
      200: { description: "Success", content: { "application/json": { schema: { type: "object" } } } },
      201: { description: "Created" },
      400: error("Invalid input; the hint says what to fix"),
      401: error("Missing, wrong or replaced install code"),
      403: error("Paused household, a person who stopped practice emails, missing consent, or a full household"),
      404: error("Unknown member, drill or tool"),
      409: error("Conflict, such as a duplicate member or a drill that can't be cancelled"),
      429: error("A household limit was reached"),
      500: error("Something went wrong on Family Drill's side; try again later"),
      502: error("The email provider rejected or didn't confirm the request"),
    },
  } }]));
  return Response.json({
    openapi: "3.1.0",
    info: { title: "Family Drill assistant API", version: "1.0.0", description: `Safe, fictional scam-practice drills for one household. Read ${appBaseUrl()}/agent.md before calling.` },
    servers: [{ url: appBaseUrl() }],
    security: [{ installCode: [] }],
    components: {
      securitySchemes: { installCode: { type: "http", scheme: "bearer", description: "The organizer's install code from /install, or an OAuth access token from /oauth/token." } },
      schemas: { Error: { type: "object", required: ["error"], properties: { error: { type: "string", description: "Machine-readable snake_case code." }, hint: { type: "string", description: "What to do next." } } } },
    },
    paths,
  });
}
