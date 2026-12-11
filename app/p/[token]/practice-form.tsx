"use client";

import { useState } from "react";
import { SubmitButton } from "../../submit-button";

// The inputs have no name attribute, so the browser never sends what is typed. The only thing that
// leaves the page is whether anything was typed at all.
export function PracticeSignIn({ action }: { action: (formData: FormData) => void | Promise<void> }) {
  const [typed, setTyped] = useState(false);
  return <form action={action} onInput={(event) => setTyped([...event.currentTarget.querySelectorAll<HTMLInputElement>("input[data-practice]")].some((input) => input.value.length > 0))}>
    <input type="hidden" name="typed" value={typed ? "1" : "0"} />
    <label>Email<input type="email" autoComplete="off" data-practice /></label>
    <label>Password<input type="password" autoComplete="off" data-practice /></label>
    <SubmitButton>Sign in</SubmitButton>
  </form>;
}
