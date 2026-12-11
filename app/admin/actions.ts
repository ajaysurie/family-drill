"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "../../auth";
import { createBotDrill, setPaused } from "../../lib/store";

// Errors travel as known codes only; the page maps each to fixed text, so the URL can't inject a message.
export async function sendDrill(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const result = await createBotDrill(session.user.id, String(formData.get("memberId")), String(formData.get("scenarioId") ?? "surprise"), undefined, { createdVia: "web" });
  if ("error" in result) redirect(`/admin?sendError=${result.error}`);
  revalidatePath("/admin");
  const at = result.attempt.scheduledFor;
  redirect(at && Date.parse(at) > Date.now() + 60_000 ? `/admin?scheduled=${encodeURIComponent(at)}` : "/admin?sent=1");
}

export async function resumeDrills() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  await setPaused(session.user.id, false);
  revalidatePath("/admin");
  redirect("/admin");
}
