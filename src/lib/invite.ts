// Invitation message, sent by the owner from their own email, WhatsApp or share sheet.
// No React Native imports, so it is easy to test.
import { formatDate } from './dates';

export interface InviteText { subject: string; body: string }

const ROLE_WHAT: Record<string, string> = {
  admin: 'manage the business', staff: 'record purchases, payments and invoices', viewer: 'see the records',
};

/** The message for an invitation. `appUrl` is where the app opens (the web address); without it the steps still make sense. */
export function inviteText({ business, inviter, email, role, expires, appUrl }: {
  business: string; inviter: string | null; email: string; role: string; expires: string; appUrl: string | null;
}): InviteText {
  const steps = [
    appUrl ? `1. Open ${appUrl}` : '1. Open the CredTrack app',
    `2. Create an account (or sign in) with this email: ${email}`,
    `3. Tap Accept on the invitation from ${business}`,
  ];
  return {
    subject: `Join ${business} on CredTrack`,
    body: `Hello,\n\n${inviter ? `${inviter} has` : 'You have been'} invited you to join ${business} on CredTrack as ${role}, so you can ${ROLE_WHAT[role] ?? 'use the app'}.\n\n${steps.join('\n')}\n\nThe invitation is valid until ${formatDate(expires.slice(0, 10))}.`
      .replace('You have been invited you', 'You have been invited'),
  };
}

export const mailtoUrl = (to: string, t: InviteText) => `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(t.subject)}&body=${encodeURIComponent(t.body)}`;
export const whatsAppShareUrl = (t: InviteText) => `https://wa.me/?text=${encodeURIComponent(t.body)}`;
