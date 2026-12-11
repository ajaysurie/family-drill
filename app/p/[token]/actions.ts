"use server";
import { redirect } from "next/navigation";
import { recordCredentialSubmit } from "../../../lib/store";

// The form carries only typed=1 or typed=0. The practice fields have no names, so their values never leave the browser.
export async function submitPortal(token: string, formData: FormData) {
  await recordCredentialSubmit(token, formData.get("typed") === "1");
  redirect(`/d/${token}?submitted=1`);
}
