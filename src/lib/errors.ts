import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
export class AppError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function errorResponse(error: unknown) {
  if (error instanceof ZodError)
    return Response.json(
      {
        error: {
          message: error.issues[0]
            ? `${error.issues[0].path.join('.')}: ${error.issues[0].message}`
            : 'Invalid input.',
          fields: error.flatten(),
        },
      },
      { status: 422 },
    );
  if (error instanceof AppError)
    return Response.json({ error: { message: error.message } }, { status: error.status });
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    ['P2002', 'P2034'].includes(error.code)
  )
    return Response.json(
      { error: { message: 'This record changed or already exists. Refresh and retry.' } },
      { status: 409 },
    );
  console.error('Request failed', error instanceof Error ? error.name : 'UnknownError');
  return Response.json(
    { error: { message: 'The request could not be completed. Please retry.' } },
    { status: 500 },
  );
}
