"use client";

import { useActionState } from "react";
import { SubmitButton } from "../submit-button";
import { createMember, type AddMemberState } from "./actions";

export function AddMemberForm() {
  const [state, action] = useActionState<AddMemberState, FormData>(createMember, {});
  return <form action={action} className="card add-member">
    <h2>Add family member</h2>
    <label>Name<input name="name" required maxLength={40} autoComplete="off" /></label>
    <label>Email<input name="email" type="email" required autoComplete="off" /></label>
    <label className="check"><input type="checkbox" name="headsUp" defaultChecked />Send them a heads-up email (recommended)</label>
    <SubmitButton className="secondary" pendingLabel="Adding...">Add family member</SubmitButton>
    {state.error && <p className="notice" role="alert">{state.error}</p>}
    {state.added && <p className="notice" role="status">{state.added}</p>}
  </form>;
}
