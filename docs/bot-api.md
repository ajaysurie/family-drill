# Bot API contract

This is the contract between a bot and Family Drill. A bot can be any assistant, such as Grok Bot, Meta Muse, an MCP client, or a script. It describes the current routes under `app/api/bot/*` and `app/api/mcp/*`. It is not organizer setup documentation. The app serves the behavior guide for assistants at `/agent.md`.

## Ways to connect

All three routes call the same registry in `lib/bot-tools.ts`, so they share validation, hints, and safety checks.

1. **MCP.** Use `POST /api/mcp` with the bearer header, or `POST /api/mcp/<bot_token>` for clients that can only store a URL. The server is stateless Streamable HTTP. It takes JSON-RPC 2.0 over POST, answers with `application/json`, and uses no SSE stream or session header. It speaks MCP 2026-07-28 (no handshake; `server/discover`, `ping`, `tools/list`, and `tools/call`, with the `MCP-Protocol-Version`, `Mcp-Method`, and `Mcp-Name` headers checked against the body, and `ttlMs` and `cacheScope` caching hints on discover and list results) and the earlier revisions back to 2024-11-05 (`initialize` first). Notifications return `202`, and `GET` returns `405`. A JSON-RPC batch may hold up to 10 messages, and they run one at a time so household limits see each call. Tool annotations mark every call that sends email, overwrites settings, or cancels something as destructive.
2. **HTTPS tools.** Send `POST /api/bot/tools/<tool_name>` with a JSON object of arguments. An empty body counts as `{}`. `GET /api/bot/tools` lists every tool with its JSON schema, and `/openapi.json` describes the same operations.
3. **REST routes.** The routes below remain for existing bots.

Tool names: `get_status`, `list_members`, `add_member`, `update_member`, `stop_member`, `remove_member`, `get_preferences`, `update_preferences`, `list_scenarios`, `send_drill`, `cancel_drill`, `list_drills`, `get_drill`, `record_report`, `get_family_report`, `list_events`, `pause_drills`, `resume_drills`. Errors return `{ "error": "<code>", "hint": "<what to do next>" }`. An unexpected failure returns `500` with `internal_error`, never an empty body.

Two rules matter most for agents. `add_member` takes `agreed: true`, set only after the organizer confirms the person agreed, and accepts only the organizer's own family or people who live with them. `send_drill` takes an optional `idempotencyKey`: reuse it when retrying and the first drill comes back with `replayed: true` instead of a second email.

## OAuth for MCP connectors

Assistants that add connectors by URL and sign in, such as Meta Muse, Claude, and ChatGPT, use OAuth 2.1 with PKCE:

1. An unauthenticated `POST /api/mcp` returns `401` with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"`.
2. The resource metadata names the app origin as the authorization server. `/.well-known/oauth-authorization-server` lists the endpoints.
3. The client registers at `POST /oauth/register` with up to 10 `redirect_uris`. HTTPS, localhost, and native-app schemes are allowed. For `http://localhost`, `http://127.0.0.1` and `http://[::1]` redirects the port is ignored when matching, as RFC 8252 requires for native apps such as Claude Code. The response carries a `client_id` and uses no client secret. A client can skip this step by using the HTTPS URL of its client metadata document as `client_id`. Family Drill fetches that document at sign-in and accepts it only if its `client_id` matches the URL and its `redirect_uris` pass the same rules. Documents on private or internal addresses are refused, the connection goes to the address that was checked, and bodies over 16 KB are cut off.
4. The organizer opens `/oauth/authorize` with `response_type=code`, `code_challenge`, and `code_challenge_method=S256`. A signed-out organizer goes to `/login` and comes back. The consent page names the client and where it returns to. Any problem found before the organizer chooses Allow or Cancel is shown on Family Drill's own page and is never redirected, so the endpoint cannot be used as an open redirect.
5. `POST /oauth/token` with `grant_type=authorization_code`, the `code`, and the `code_verifier` returns `{ "access_token", "token_type": "Bearer", "scope": "family-drill" }`. Codes expire after 10 minutes and work once.

The access token is the household's install code, so **Replace code** on `/install` disconnects every assistant at once.


The install bootstrap is the exception to token authentication:

1. The organizer signs in to Family Drill by magic link in a browser.
2. `POST /api/bot/install/start` uses that verified Auth.js session. It accepts no organizer identity in the request body.
3. A successful request activates the household agreement for bot writes, rotates the install credentials (a paused household stays paused), and returns `installId`, `botToken`, `active`, `organizerEmail`, `caps`, and `householdPaused` with status `201`. It returns `401` without a verified organizer session and `404` when that organizer has no household.

All other bot routes accept either of these headers:

```http
Authorization: Bearer <bot_token>
```

```http
X-Family-Drill-Token: <bot_token>
```

The bearer header takes precedence when both are present. Missing, unknown, or inactive install tokens receive `401 { "error": "Unauthorized", "hint": ... }`. A body that isn't JSON receives `400 { "error": "Invalid JSON", "hint": ... }`. These two strings predate the snake_case codes and stay as they are for existing bots. The bot token is an app credential, not an email-provider key; keep it out of templates, chat transcripts, and client-side code.

## Endpoints

### Install state

#### `POST /api/bot/install/start`

Rotates credentials from the verified organizer browser session, as described above. Creating a new credential invalidates the previous token for that household. Visiting the `/install` page does **not** rotate the code; only this route and the page's **Replace code** button do.

#### `GET /api/bot/install`

Returns the authenticated install's public state: `active`, `organizerEmail`, `caps`, and `householdPaused`. Current capabilities are `members:read`, `members:write`, `drills:send`, `events:read`, and `household:pause`.

#### `GET /api/bot/health`

Returns `ok`, `installActive`, and `householdPaused` for the authenticated install.

### Family roster

#### `GET /api/bot/members`

Returns `{ "members": [...] }`. Each member contains `id`, `name`, and `email`, and results are ordered by name.

#### `POST /api/bot/members`

Adds a member. The JSON body requires a `name` (a first name of up to 40 letters; spaces, hyphens, apostrophes and periods are fine, digits, links and `@` are not) and a valid `email`. On this route `agreed` defaults to `true`, because the organizer named the person under the household agreement; the tools API asks for it explicitly. The optional `relationship` is a short word such as `mom`. The optional boolean `sendHeadsUp` sends the member a branded Family Drill email that explains the program and the 4-question scam check. The response is `{ "member": ..., "headsUpSent": boolean }` with status `201`. Invalid JSON or fields receive `400`. A duplicate email receives `409`. An inactive household agreement, a paused install, or a full household of 12 members receives `403`. Someone who stopped practice emails themselves can't be added again: `403 stopped_themselves`. A household can add up to 12 people a day: `429 add_limit`. Heads-up emails go to each address at most once a month and at most 12 a day per household; when one isn't sent, the response says why in `headsUpNote`.

#### `PATCH /api/bot/members/:id`

Updates `name`, `email`, `relationship`, or `receivingDrills`, with the same name and email rules as adding. A body with none of them receives `400 nothing_to_update`. Someone who stopped practice emails themselves can only restart them from their own lesson page, so `receivingDrills: true` for them receives `403 stopped_themselves`. Set `receivingDrills` to `false` when someone asks to stop: they get no more drills, and their history stays. That change works even while the household is paused. The route returns `{ "member": ... }` with `receivingDrills`, `400` for invalid input, `404` when the member is not in the organizer's household, or `403` for other changes while operation is paused or inactive.

#### `DELETE /api/bot/members/:id`

Cancels any drill scheduled for the member, then deletes them and all their drill history, and returns `204` with no body. Rate limits still count drills sent to them. It returns `404` for an unknown or other-household member. To stop someone's drills and keep their history, use `PATCH` with `receivingDrills: false` instead.

### Drill queue

#### `POST /api/bot/drills`

Queues a drill using an optional JSON body:

```json
{
  "memberId": "member-id",
  "scenarioId": "surprise",
  "sendAt": "2026-09-11T14:00:00Z"
}
```

All three fields are optional strings, and the body itself is optional. Send an `Idempotency-Key` header (or an `idempotencyKey` field) to make retries safe: a repeat returns the first drill with status `200` and `replayed: true`. Without a key, the same request for the same person (same `memberId`, `scenarioId` and `sendAt`) within two minutes is also treated as a retry, unless the first one failed. Without `memberId`, the app picks the member with the fewest drills and skips anyone who got a drill in the last 12 hours. The default `scenarioId` is `surprise`, which picks an enabled scenario the member has not seen, from a different category than their last drill. Without `sendAt`, the drill sends now. On this route a `sendAt` without `Z` or an offset is read as UTC, as it always was; the tools API refuses such a time rather than guess. A `sendAt` in the past also sends now. The app refuses a `sendAt` more than 72 hours ahead.

Quiet hours use the household's `timeZone` preference. A time before 08:00 or at or after 21:00 local time moves to 08:00 local. A household with no time zone yet gets its drill at the requested time; the setup page saves the organizer's browser time zone when none is set. Surprise picks skip anyone with a drill landing within 12 hours of the new drill's delivery time. The app hands future times to Resend's scheduler. A household can create at most five drills in any one-hour window, counted under a per-household lock so parallel calls can't exceed it, and removing a member doesn't reset the count. Production sends through Resend when `MAIL_ADAPTER=resend`. Other environments use the console adapter.

A drill to a member whose `receivingDrills` is `false` fails with `403` and `member_opted_out`. A successful response has status `201` and contains `drillId`, `memberId`, `memberName`, `scenarioId`, `scenarioLabel`, `from`, `brand`, `previewUrl` (a public preview of the email for the organizer), `scheduledFor`, `scheduledForLocal` when the household has a time zone, and, on this route only, `revealPath`, the same public preview as a path. The relative's own lesson link is never returned. The errors are:

- `400` for invalid input: `scenario_not_found`, `scenario_disabled`, `invalid_send_at`, `send_at_too_far`, `no_members`, or `no_enabled_categories`
- `400` for `member_not_found` on this route (the tools API answers `404`)
- `403` with `household_paused_or_inactive` for an inactive agreement or paused install (before this version the code was `install_inactive_or_paused`), or `member_opted_out`
- `429` for `rate_limited` or `everyone_recently_drilled`
- `502` for `delivery_failed`, which also records a `drill.failed` event

#### `GET /api/bot/drills?memberId=<id>`

Lists drills newest first. Each item has `drillId`, `memberId`, `memberName`, `scenarioId`, `scenarioLabel`, `fromName`, `category`, `createdAt`, `scheduledFor`, `outcome`, and the flags `clicked`, `confirmedByMember`, `enteredDetails`, and `reported`. `createdAt` is when the drill was queued and `scheduledFor` is when it sends. The `outcome` is one of `scheduled`, `sent`, `clicked`, `entered-details`, `reported`, `cancelled`, or `failed`.

The `cancel_drill` tool, or `POST /api/bot/tools/cancel_drill`, cancels a drill whose outcome is `scheduled` and removes it from the email provider's queue. It returns `409` with `not_cancellable` for any other drill. Setting a member's `receivingDrills` to `false`, removing a member, and pausing the household all cancel scheduled drills too, and report them in `cancelledDrills`. If the email provider doesn't confirm a cancellation, the drill is listed in `notCancelled` with a reason, and the other drills are still cancelled.

#### `POST /api/bot/drills/:id/report`

Records `drill.reported` when the organizer says the member spotted the drill and told them. Check first that the sender or subject they describe matches the drill. Returns `{ "recorded": true, "from", "subject" }`, `404` for an unknown drill, or `409` with `drill_not_delivered` for a drill that is scheduled, cancelled, or failed. In that case the email the person saw was not a practice one.

#### `GET /api/bot/drills/:id`

Returns coaching detail for one of the organizer's drills. It has everything in the drill list item plus `lessonBullets`, `clues`, a short `coachingScript`, `lureDeliberate`, and `lureEngagementMethod`. The method is `explicit_button` only after the member presses the confirmation button on the lesson page. Otherwise it is `null`. An unknown drill, or one from another household, receives `404`.

### Reports and scenarios

- `GET /api/bot/status` returns `canSendDrills`, `householdPaused`, `organizerName`, `timeZone`, `quietHours`, `memberCount`, `receivingDrills`, `enabledCategories`, and suggested `nextSteps`, the same as `get_status`.
- `GET /api/bot/report`: per-member `drillsSent`, `clicked`, `enteredDetails`, `reported`, and `lastDrill`.
- `GET /api/bot/scenarios`: every scenario with `id`, `category`, `topic`, `from`, `subject`, `tactic`, and `enabled`.

### Events

#### `GET /api/bot/events?since=<cursor>`

Returns an array of events ordered oldest first. Each item contains `cursor`, `type`, `at`, `drillId`, `memberName`, and `summary`. Event types in the schema are:

- `drill.sent`
- `drill.revealed`
- `lure.engaged`
- `credentials.submitted`
- `drill.reported`
- `drill.cancelled`
- `drill.failed`
- `member.stopped` (the person stopped practice emails themselves; `drillId` is `null`)
- `member.restarted` (the person turned them back on themselves; `drillId` is `null`)

Pass the last event's `cursor` as `since` to request later events. The `list_events` tool returns at most `limit` events (default 50) with `nextCursor` and `hasMore`. If `since` is not a known event ID but parses as a date, it acts as an exclusive timestamp cutoff. An absent or unusable cursor returns all events. Events are scoped to the authenticated organizer.

A script on the lesson page or practice sign-in page records `drill.revealed` after the page loads in a browser, and the page says so to the reader. A bare GET, email open, preview, or link-scanner prefetch records nothing. Only the explicit button POST records `lure.engaged`. Pressing **Sign in** on a practice sign-in page records `lure.engaged`, and `credentials.submitted` only if something was typed. The browser sends only that yes-or-no flag, never the field values. A unique database constraint allows each event type at most once per drill.

### Pause and resume

#### `POST /api/bot/pause`

Sets `householdPaused` to `true`, cancels every scheduled drill, and returns the install's public state plus `cancelledDrills` (and `notCancelled` if the provider didn't confirm one). Resume never brings cancelled drills back.

#### `POST /api/bot/resume`

Sets `householdPaused` to `false` and returns the install's public state. Resume does not activate an agreement by itself. The next authenticated write from an active, unpaused legacy install activates a draft agreement.

Pausing blocks roster writes and new drills. Read-only install, health, member, event, and drill-detail requests remain available. An inactive install token cannot authenticate at all.

## Safety boundaries

- Use only fictional organizations. Never imitate a real brand, relative, bank, government agency, or sender identity.
- A lure link must stay within Family Drill: it opens either the immediate reveal or an approved fictional portal that posts no field values and then reveals the lesson.
- Never receive or store passwords, Social Security numbers, payment details, form answers, or other secrets.
- Do not use tracking pixels, attachments, or downloads. A GET, email open, preview, or scanner prefetch must not count as engagement.
- Record a click only from the lesson page's script. Record a confirmed engagement only after the member presses the confirmation button or submits a fictional portal. Never score a GET, a preview, or a field value.
- Keep email-provider credentials inside the app's server-side delivery integration. They do not belong in bot actions, instructions, templates, or conversations.
- Operate only under an active household agreement. Any member can stop practice emails themselves, from the heads-up email or any practice email, and only they can turn them back on.

### Drill preferences

`GET /api/bot/preferences` returns `enabledCategories`, `smsPreview`, `timeZone`, and `organizerName`. `PATCH /api/bot/preferences` accepts any subset of those fields. `timeZone` must be an IANA name such as `America/Chicago`. `organizerName` appears in heads-up emails and lesson pages. The category values are `delivery`, `bank-payment`, `subscriptions`, `tech-support`, `school-kids`, and `account-lockout`. The bot should read these preferences when it describes choices. The server enforces them when it picks a surprise scenario and rejects a request for a disabled one, so a bot cannot bypass the household setting. SMS stays preview-only.
