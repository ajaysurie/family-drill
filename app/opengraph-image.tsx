import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { googleFonts } from "../lib/og-fonts";

export const alt = "Family Drill: teach your family to spot scams before a real one lands";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const art = `data:image/jpeg;base64,${await readFile(join(process.cwd(), "public/brand/family-check.jpg"), "base64")}`;

export default async function OpenGraphImage() {
  return new ImageResponse(<div style={{ display: "flex", width: "100%", height: "100%", background: "#fbfaf5", fontFamily: "Manrope", color: "#17312b" }}>
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 670, padding: "64px 0 64px 72px" }}>
      <div style={{ display: "flex", alignItems: "center", fontSize: 34, fontWeight: 800 }}>
        <svg width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="31" fill="#dff3e9" /><path d="M13 31 32 15l19 16v21H13Z" fill="#fbfaf5" stroke="#17312b" strokeWidth="4" strokeLinejoin="round" /><path d="M25 52V37h14v15" fill="#dff3e9" stroke="#17312b" strokeWidth="4" strokeLinejoin="round" /><path d="M23 29c2-5 7-5 9 0 2-5 7-5 9 0 0 5-9 10-9 10s-9-5-9-10Z" fill="#176b52" /></svg>
        <span style={{ marginLeft: 18 }}>Family Drill</span>
      </div>
      <div style={{ display: "flex", fontSize: 64, fontWeight: 800, lineHeight: 1.06, letterSpacing: -2.5 }}>Teach your family to spot scams before a real one lands.</div>
      <div style={{ display: "flex", fontSize: 22, fontWeight: 800, color: "#176b52" }}>Works with Claude, ChatGPT, Grok and Meta Muse</div>
    </div>
    <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "center", position: "relative" }}>
      <div style={{ position: "absolute", top: 100, left: 76, width: 440, height: 470, borderRadius: 220, background: "#dff3e9", transform: "rotate(-4deg)" }} />
      <img src={art} alt="" width={440} height={500} style={{ objectFit: "cover", borderRadius: 28, boxShadow: "0 18px 40px rgba(23,49,43,0.12)" }} />
    </div>
  </div>, { ...size, fonts: await googleFonts("Manrope", [500, 800]) });
}
