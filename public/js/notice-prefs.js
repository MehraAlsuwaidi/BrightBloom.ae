// Notification kinds, the filter over them, and what a person has switched off.
import { html, api, user, state, toast } from './core.js';

export const KINDS = { orders: 'Orders', payments: 'Payments', production: 'Production and delivery', messages: 'Messages', reminders: 'Reminders', announcements: 'Announcements' };

export const kindFilter = (items) => {
  const present = Object.keys(KINDS).filter((k) => items.some((n) => n.category === k));
  return present.length > 1 && html`<select data-kind aria-label="Show"><option value="">All kinds</option>
    ${present.map((k) => html`<option value="${k}">${KINDS[k]}</option>`)}</select>`;
};

/** Customers may turn off announcements; their own order updates always come. */
export const preferences = (kinds, cls) => html`
  <details class="${cls}"><summary>Notification preferences</summary>
    <fieldset class="prefs" data-prefs><legend>Notify me about</legend>
      ${kinds.map((k) => html`<label class="check"><input type="checkbox" value="${k}" ${user().muted?.includes(k) ? '' : 'checked'}> ${KINDS[k]}</label>`)}
    </fieldset>
  </details>`;

export function bindPreferences(root) {
  root.querySelector('[data-prefs]')?.addEventListener('change', async (event) => {
    const muted = [...event.currentTarget.querySelectorAll('input:not(:checked)')].map((i) => i.value);
    try {
      const { user: updated } = await api('/me', { method: 'PATCH', body: { muted } });
      state.site.user = updated;
      toast('Preferences saved.');
    } catch (error) {
      toast(error.message);
    }
  });
}
