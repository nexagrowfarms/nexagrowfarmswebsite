export const roles = ['user','support','marketing','content','business','founder','cto','admin'] as const;
export type Role = typeof roles[number];
export const labels: Record<Role,string> = {
  user: 'Customer', cto: 'CTO', founder: 'Founder', business: 'Business admin',
  admin: 'Business admin (legacy)', support: 'Support', marketing: 'Marketing', content: 'Content',
};
export const isRole = (value: unknown): value is Role =>
  typeof value === 'string' && roles.some(r => r === value);
export const isStaff = (role: unknown): role is Exclude<Role,'user'> => isRole(role) && role !== 'user';
export const finance = (role: unknown) => role === 'cto' || role === 'founder';
export const operations = (role: unknown) => finance(role) || role === 'business' || role === 'admin';

export function manages(actor: Role, target: Role) {
  if (!operations(actor) || target === 'cto') return false;
  if (target === 'founder') return actor === 'cto';
  if (target === 'admin' || target === 'business') return finance(actor);
  return ['user','support','marketing','content'].includes(target);
}
export function canChange(actor: Role, current: Role, next: Role) {
  return current !== next && next !== 'admin' && manages(actor, current) && manages(actor, next);
}

export const kinds = ['banner','story','decision'] as const;
export type Kind = typeof kinds[number];
export function canSubmit(role: Role, kind: Kind) {
  if (!kinds.includes(kind)) return false;
  return operations(role) || (role === 'marketing' && kind === 'banner') ||
    (role === 'content' && kind === 'story');
}
export function canDecide(role: Role, kind: Kind, lastReviewer?: Role) {
  if (!operations(role) || (kind === 'decision' && !finance(role))) return false;
  if (lastReviewer === 'cto') return role === 'cto';
  if (lastReviewer === 'founder') return finance(role);
  return true;
}
