"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "../../auth";
import { isValidTimeZone } from "../../lib/drill-planning";
import { activateHousehold, addMember, allCategories, sendHeadsUp, setDrillPreferences, type AddMemberError } from "../../lib/store";
import { cleanEmail, cleanName } from "../../lib/validation";

export async function activateAgreement() {
  const session = await auth(); if (!session?.user?.id) throw new Error("Organizer session required");
  await activateHousehold(session.user.id);
  revalidatePath("/household");
  revalidatePath("/admin");
}

export type AddMemberState = { error?: string; added?: string };
const addErrors: Record<AddMemberError, string> = {
  household_not_found: "We couldn't find your household. Sign in again and retry.",
  member_exists: "That email is already in your household.",
  household_full: "A household can have up to 12 people.",
  stopped_themselves: "This person stopped practice emails themselves, so they can't be added again. Only they can turn practice emails back on.",
  add_limit: "You've added the most people allowed in one day. Try again tomorrow.",
};

export async function createMember(_previous: AddMemberState, formData: FormData): Promise<AddMemberState> {
  const session = await auth(); if (!session?.user?.id) return { error: "Your session ended. Sign in again." };
  const name = cleanName(formData.get("name")), email = cleanEmail(formData.get("email"));
  if (!name) return { error: "Enter a first name using letters only, up to 40 characters." };
  if (!email) return { error: "Enter a valid email address." };
  const result = await addMember(session.user.id, name, email, null, "web");
  if ("error" in result) return { error: addErrors[result.error] };
  const headsUp = formData.get("headsUp") === "on" ? await sendHeadsUp(session.user.id, result.member.id) : undefined;
  revalidatePath("/household");
  revalidatePath("/admin");
  return { added: headsUp?.sent ? `${name} was added. We sent them a heads-up email.` : headsUp ? `${name} was added. The heads-up email wasn't sent; your assistant can try again later.` : `${name} was added.` };
}

export async function savePreferences(formData: FormData) {
  const session = await auth(); if (!session?.user?.id) redirect("/login");
  const rawName = String(formData.get("organizerName") ?? "").trim(), rawZone = String(formData.get("timeZone") ?? "").trim();
  const organizerName = rawName ? cleanName(rawName) : undefined;
  if (organizerName === null) redirect("/household?prefs=name");
  if (rawZone && !isValidTimeZone(rawZone)) redirect("/household?prefs=zone");
  await setDrillPreferences(session.user.id, { enabledCategories: allCategories.filter((category) => formData.getAll("category").includes(category)), smsPreview: formData.get("smsPreview") === "on", ...(organizerName && { organizerName }), ...(rawZone && { timeZone: rawZone }) });
  revalidatePath("/household");
  redirect("/household?prefs=saved");
}
