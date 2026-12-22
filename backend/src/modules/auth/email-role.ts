import type { Role } from '../../database/enums';

/** Email domains the university gives its members. The match is exact: subdomains and look-alikes don't count. */
export const STUDENT_EMAIL_DOMAIN = 'student.usv.ro';
export const TEACHER_EMAIL_DOMAIN = 'usm.ro';

/**
 * Role of a self-registered account (FR-01, FR-02): it comes from the email domain, never from the caller.
 * Anyone outside the university is an external; an administrator can change the role later.
 */
export function roleForEmail(email: string): Exclude<Role, 'admin'> {
  const address = email.trim().toLowerCase();
  const domain = address.slice(address.lastIndexOf('@') + 1);
  if (domain === STUDENT_EMAIL_DOMAIN) return 'student';
  if (domain === TEACHER_EMAIL_DOMAIN) return 'teacher';
  return 'external';
}
