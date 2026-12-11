"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { BOT_INSTALL_URL } from "../lib/bot-install";
import { CopyBlock } from "./copy-button";

type Assistant = "claude" | "chatgpt" | "grok" | "muse" | "other";
const tabs: [Assistant, string][] = [["claude", "Claude"], ["chatgpt", "ChatGPT"], ["grok", "Grok"], ["muse", "Meta Muse"], ["other", "Other"]];

// Pasted after the connector is signed in, so it never carries the install code.
export const setupMessage = (appUrl: string) => `Help me set up Family Drill, a safe scam-practice program for my family. Use the Family Drill connector. Read the guide at ${appUrl}/agent.md, then check my setup status and walk me through it one question at a time.`;

// Only for an assistant that can't add a connector at all. It carries the install code, so it stays behind "Can't sign in?".
export const fallbackMessage = (appUrl: string, code: string) => `Help me set up Family Drill, a safe scam-practice program for my family. Read the guide at ${appUrl}/agent.md. My install code is ${code}. Keep it in your secure credential storage, don't repeat it back to me, and send it as a Bearer token when you call the Family Drill tools. Then check my setup status and walk me through it one question at a time.`;

// Family Drill speaks only Streamable HTTP, so the request names it rather than letting Muse guess.
const museRequest = (connectorUrl: string) => `Create a Custom Connector named Family Drill for the remote MCP server ${connectorUrl}. Use Streamable HTTP with OAuth sign-in. Start the secure sign-in flow, and don't ask me for credentials in chat.`;

// With a code (the setup page) the fallback has the code ready to copy. Without one (the public docs) it asks the
// reader to sign in, rather than offering a placeholder that would fail if pasted.
export function AssistantSetup({ appUrl, code }: { appUrl: string; code?: string }) {
  const [active, setActive] = useState<Assistant>("claude");
  const connectorUrl = `${appUrl}/api/mcp`;
  const url = <CopyBlock value={connectorUrl} label="Copy URL" compact />;
  const message = <CopyBlock value={setupMessage(appUrl)} label="Copy message" />;
  const cantSignIn = (withMessage = false) => <details className="fallback"><summary>Can&apos;t sign in?</summary>
    <p className="fallback-warning">Connect with your install code instead. Anyone who has it can manage your family&apos;s drills, so keep it private.</p>
    {code ? <>
      <p>If your assistant has a secure place for keys, such as a connector&apos;s Authorization header, save the code there as a Bearer token.</p>
      <CopyBlock value={code} label="Copy code" compact />
      <p>If it only accepts a web address, use this private URL. It contains the code.</p>
      <CopyBlock value={`${appUrl}/api/mcp/${code}`} label="Copy URL" compact />
      {withMessage && <>
        <p>If your assistant can&apos;t add a connector at all, paste this message instead. It contains your install code, so only use it with an assistant you trust.</p>
        <CopyBlock value={fallbackMessage(appUrl, code)} label="Copy message" />
      </>}
    </> : <p><Link className="text-link" href="/login">Sign in to see your install code →</Link></p>}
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
      <li>Name it Family Drill, paste this URL, and choose OAuth sign-in.{url}</li>
      <li>ChatGPT shows the same warning for every custom server. Choose <b>I understand and want to continue</b>, then <b>Create as a plugin</b>, and install it.</li>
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
        <li>When your assistant asks, sign in to Family Drill with your email and choose <b>Allow</b>.{cantSignIn(true)}</li>
        {paste}
      </ol>
      <p className="help">Building your own assistant? Read the <a href="/agent.md">assistant guide</a>, the <a href="/openapi.json">OpenAPI spec</a>, and the <a href="https://github.com/ajaysurie/family-drill/blob/main/docs/bot-api.md">API notes on GitHub</a>.</p>
    </>,
  };

  return <div className="assistant-setup">
    <div className="tabs" role="tablist" aria-label="Choose your assistant">
      {tabs.map(([id, label]) => <button key={id} id={`assistant-tab-${id}`} type="button" role="tab" aria-selected={active === id} aria-controls="assistant-panel" className={active === id ? "tab active" : "tab"} onClick={() => setActive(id)}>{label}</button>)}
    </div>
    {/* Keyed by tab, so a "Copied" label or an open "Can't sign in?" never carries over to another tab. */}
    <div role="tabpanel" key={active} id="assistant-panel" aria-labelledby={`assistant-tab-${active}`} className="tab-panel">{panels[active]}</div>
  </div>;
}
