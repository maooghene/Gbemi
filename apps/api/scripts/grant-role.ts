// Usage: npm run grant-role -- you@example.com PLATFORM_ADMIN
import { createDb } from '@gbemi/database';
import { roleSchema } from '@gbemi/validation';
import { loadEnvFile } from '../src/config';

loadEnvFile();
const [email, role] = process.argv.slice(2);
const parsed = roleSchema.safeParse(role);
if (!email || !parsed.success || !process.env.DATABASE_URL) {
  console.error(`Usage: npm run grant-role -- <email> <${roleSchema.options.join('|')}>`);
  process.exit(1);
}

const db = createDb(process.env.DATABASE_URL);
const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
if (!user) {
  console.error('No user with that email');
  process.exit(1);
}
await db.$transaction([
  db.roleAssignment.upsert({
    where: { userId_role_scopeId: { userId: user.id, role: parsed.data, scopeId: '' } },
    create: { userId: user.id, role: parsed.data },
    update: {},
  }),
  db.auditLog.create({ data: { actor: 'cli', action: 'role.grant', targetId: user.id, detail: { role: parsed.data } } }),
]);
console.log(`Granted ${parsed.data} to ${email}`);
await db.$disconnect();
