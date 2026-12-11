"use client";

import { useState, type ReactNode } from "react";
import { BOT_INSTALL_URL } from "../lib/bot-install";
import { CopyBlock } from "./copy-button";

type Assistant = "claude" | "chatgpt" | "grok" | "muse" | "other";
const tabs: [Assistant, string][] = [["claude", "Claude"], ["chatgpt", "ChatGPT"], ["grok", "Grok"], ["muse", "Meta Muse"], ["other", "Other"]];

// Pasted after the connector is signed in, so it never carries the install code.
export const setupMessage = (appUrl: string) => `Help me set up Family Drill, a safe scam-practice program for my family. Use the Family Drill connector. Read the guide at ${appUrl}/agent.md, then check my setup status and walk me through it one question at a time.`;

// Only for an assistant that can't add a connector at all. It carries the install code, so it stays behind "Can't sign in?".
export const fallbackMessage = (appUrl: string, code: string) => `Help me set up Family Drill, a safe scam-practice program for my family. Read the guide at ${appUrl}/agent.md. My install code is ${code}. Keep it in your secure credential storage, don't repeat it back to me, and send it as a Bearer token when you call the Family Drill tools. Then check my setup status and walk me through it one question at a time.`;

const museRequest = (connectorUrl: string) => `Create a Custom Connector named Family Drill for the remote MCP server ${connectorUrl} using OAuth sign-in. Start the secure sign-in flow, and don't ask me for credentials in chat.`;

// With a real code this renders ready-to-paste values; without one it shows placeholders for the docs.
export function AssistantSetup({ appUrl, code }: { appUrl: string; code?: string }) {
  const [active, setActive] = useState<Assistant>("claude");
  const shown = code ?? "YOUR-INSTALL-CODE";
  const connectorUrl = `${appUrl}/api/mcp`;
  const privateUrl = `${appUrl}/api/mcp/${shown}`;
  const url = <CopyBlock value={connectorUrl} label="Copy URL" />;
  const message = <CopyBlock value={setupMessage(appUrl)} label="Copy message" />;
  const cantSignIn = (extra?: ReactNode) => <details className="fallback"><summary>Can&apos;t sign in?</summary>
    <p>Use your install code instead. If your assistant has a secure place for keys, such as a connector&apos;s Authorization header, save the code there as a Bearer token.</p>
    <CopyBlock value={shown} label="Copy code" />
    <p>If it only accepts a web address, connect with this private URL instead.</p>
    <CopyBlock value={privateUrl} label="Copy private URL" />
    {extra}
    <p className="fallback-warning"><strong>Keep these private.</strong> Anyone with your install code or this URL can manage your family&apos;s drills.</p>
  </details>;
  const signIn = (assistant: string) => <li>When {assistant} asks, sign in to Family Drill with your email and choose <b>Allow</b>.{cantSignIn()}</li>;
  const paste = <li>Start a new chat and paste this message.{message}</li>;

  const panels: Record<Assistant, ReactNode> = {
    claude: <ol className="setup-list">
      <li>In Claude, open <b>Customize</b>, then <b>Connectors</b>, and choose <b>Add</b>, then <b>Add custom connector</b>.</li>
      <li>Paste this URL, choose <b>Continue</b>, then <b>Add</b>.{url}</li>
      {signIn("Claude")}
      {paste}
    </ol>,
    chatgpt: <ol className="setup-list">
      <li>On chatgpt.com in a web browser, open <b>Plugins</b>, select the plus button, and add a custom server.</li>
      <li>Name it Family Drill, paste this URL, choose OAuth sign-in, then create and install the plugin.{url}</li>
      {signIn("ChatGPT")}
      <li>In a new chat, type @, pick Family Drill, and paste this message.{message}</li>
    </ol>,
    grok: <ol className="setup-list">
      {BOT_INSTALL_URL && <li>Using Grok Bot? Add the <a href={BOT_INSTALL_URL}>Family Drill bot</a> to your account first.</li>}
      <li>Go to <a href="https://grok.com/connectors">grok.com/connectors</a> and choose <b>New Connector</b>, then <b>Custom</b>.</li>
      <li>Paste this URL and finish adding the connector.{url}</li>
      {signIn("Grok")}
      {paste}
    </ol>,
    muse: <ol className="setup-list">
      <li>Paste this request into a Muse chat.<CopyBlock value={museRequest(connectorUrl)} label="Copy request" /><p className="help">If your app shows <b>Settings</b>, then <b>Connectors</b>, then <b>Add custom connector</b>, you can add this URL there instead.</p>{url}</li>
      <li>When Muse shows a <b>Connect</b> card, choose it, sign in to Family Drill with your email, and choose <b>Allow</b>.{cantSignIn()}</li>
      <li>Then paste this message.{message}</li>
      <li>Optional: ask Muse to send one surprise drill every other week and give you a short recap on Sundays.</li>
    </ol>,
    other: <>
      <ol className="setup-list">
        <li>Add Family Drill as a custom connector, which some apps call a remote MCP server, with this URL.{url}</li>
        <li>When your assistant asks, sign in to Family Drill with your email and choose <b>Allow</b>.{cantSignIn(<>
          <p>If your assistant can&apos;t add a connector at all, paste this message instead. It contains your install code, so only use it with an assistant you trust.</p>
          <CopyBlock value={fallbackMessage(appUrl, shown)} label="Copy message" />
        </>)}</li>
        {paste}
      </ol>
      <p className="help">Building your own assistant? Read the <a href="/agent.md">assistant guide</a>, the <a href="/openapi.json">OpenAPI spec</a>, and the <a href="https://github.com/ajaysurie/family-drill/blob/main/docs/bot-api.md">API notes on GitHub</a>.</p>
    </>,
  };

  return <div className="assistant-setup">
    <div className="tabs" role="tablist" aria-label="Choose your assistant">
      {tabs.map(([id, label]) => <button key={id} id={`assistant-tab-${id}`} type="button" role="tab" aria-selected={active === id} aria-controls="assistant-panel" className={active === id ? "tab active" : "tab"} onClick={() => setActive(id)}>{label}</button>)}
    </div>
    <div role="tabpanel" id="assistant-panel" aria-labelledby={`assistant-tab-${active}`} className="tab-panel">{panels[active]}</div>
  </div>;
}
