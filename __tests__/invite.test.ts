import { inviteText, mailtoUrl, whatsAppShareUrl } from '../src/lib/invite';

const base = { business: 'SecU Engineering', inviter: 'Pasindu', email: 'nimal@example.com', role: 'staff', expires: '2026-12-22T10:00:00Z', appUrl: 'https://credtrack.netlify.app' };

test('the message has the link, the email to use and the last day', () => {
  const t = inviteText(base);
  expect(t.subject).toBe('Join SecU Engineering on CredTrack');
  expect(t.body).toContain('Pasindu has invited you to join SecU Engineering on CredTrack as staff');
  expect(t.body).toContain('1. Open https://credtrack.netlify.app');
  expect(t.body).toContain('with this email: nimal@example.com');
  expect(t.body).toContain('valid until 22 Dec 2026');
});

test('without an app address or a name it still reads well', () => {
  const t = inviteText({ ...base, appUrl: null, inviter: null });
  expect(t.body).toContain('1. Open the CredTrack app');
  expect(t.body).toContain('You have been invited to join');
});

test('links keep special characters safe', () => {
  const t = inviteText({ ...base, business: 'A & B' });
  expect(mailtoUrl('a+b@x.com', t)).toMatch(/^mailto:a%2Bb%40x\.com\?subject=Join%20A%20%26%20B/);
  expect(whatsAppShareUrl(t)).toMatch(/^https:\/\/wa\.me\/\?text=Hello%2C/);
});
