import { FAILED, OutOfDate, Problem } from "./db";

export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const copyOf = (templateId: string) =>
  el<HTMLTemplateElement>(templateId).content.firstElementChild!.cloneNode(true) as HTMLElement;

// Every load starts in portal.ts, which first checks that this account is still a manager.
export const reload = () => el("portal").dispatchEvent(new Event("reload"));

export function showMessage(text: string) {
  el("message").textContent = text;
}

export const messageOf = (error: unknown) => (error instanceof Problem ? error.message : FAILED);

// The form is off while the action runs, so two taps do it once and nobody types something that is not saved.
export async function run(form: HTMLFormElement, action: () => Promise<void>) {
  const fields = [...form.elements] as HTMLInputElement[];
  const focused = document.activeElement as HTMLElement | null;
  showMessage("");
  for (const field of fields) field.disabled = true;
  try {
    await action();
  } catch (error) {
    showMessage(messageOf(error));
    if (error instanceof OutOfDate) reload();
  } finally {
    for (const field of fields) field.disabled = false;
    // A browser takes the focus away from a field or button that is switched off.
    if (document.activeElement === document.body) focused?.focus();
  }
}
