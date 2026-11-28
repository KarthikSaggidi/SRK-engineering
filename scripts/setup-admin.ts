import 'dotenv/config';
import { createInterface } from 'node:readline/promises';
import { hash } from 'bcryptjs';
import { z } from 'zod';
import { db } from '../src/lib/db';
import { passwordSchema } from '../src/schemas';
async function main() {
  let input: unknown;
  if (process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const email = await rl.question('Administrator email: ');
    const name = await rl.question('Administrator name: ');
    console.log(
      'Supply the password using SRK_ADMIN_PASSWORD, or pipe a JSON object to this command.',
    );
    rl.close();
    input = { email, name, password: process.env.SRK_ADMIN_PASSWORD };
  } else {
    let text = '';
    for await (const chunk of process.stdin) text += chunk;
    input = JSON.parse(text);
  }
  const v = z
    .object({ email: z.email(), name: z.string().min(1), password: passwordSchema })
    .parse(input);
  if (await db.user.findUnique({ where: { email: v.email.toLowerCase() } }))
    throw new Error('An account already exists for this email.');
  await db.user.create({
    data: {
      email: v.email.toLowerCase(),
      name: v.name,
      passwordHash: await hash(v.password, 12),
      role: 'SUPER_ADMIN',
    },
  });
  console.log('Super Admin created. No password has been logged.');
}
main()
  .catch(() => {
    console.error('Setup failed: check your input, password strength and database connection.');
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
