export const CATEGORIES = [
  'Full name',
  'First name',
  'Last name',
  'Email address',
  'Phone number',
  'Date of birth',
  'Home address',
  'Gender',
  'Username',
  'Password',
  'Payment card',
  'Government ID',
  'Location',
  'Employer or job title',
  'Photo',
  'Security question',
];

export const CONSENT_TYPES = [
  'Marketing emails',
  'Third-party sharing',
  'Personalized ads',
  'Analytics and cookies',
  'Terms of service accepted',
  'Privacy policy acknowledged',
];

export const CONSENT_CHOICES = ['Opted in', 'Opted out', 'Not offered', 'Unsure', 'Ticked', 'Unticked'];

export const SOURCES = ['manual', 'detected-confirmed'];

export function interactionStatus(toggled) {
  if (toggled === true) return 'You toggled this';
  if (toggled === false) return 'No interaction observed';
  return 'Interaction unknown';
}
