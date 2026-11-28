// Prints a password hash in the format stored in public.bolac_accounts.password_hash (for manual resets).
// Usage: node scripts/hash-password.mjs "new password"
import { hashPassword, passwordProblem, verifyPassword } from '../api/_lib.js';

const pass = process.argv[2];
const problem = passwordProblem(pass);
if (problem) {
  console.error(problem);
  process.exit(1);
}
const hash = await hashPassword(pass);
if (!(await verifyPassword(pass, hash))) throw new Error('hash self-check failed');
console.log(hash);
