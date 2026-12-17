import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';

/** Turn Prisma errors into readable 4xx responses instead of 500s. */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  catch(e: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const map: Record<string, [number, string]> = {
      P2002: [409, `Duplicate value: ${(e.meta?.target as string[] | undefined)?.join(', ') ?? 'record already exists'}`],
      P2025: [404, 'Record not found'],
      P2003: [400, 'Related record not found or still in use'],
    };
    const [status, message] = map[e.code] ?? [400, e.message.split('\n').pop() || 'Database error'];
    res.status(status).json({ statusCode: status, message });
  }
}

export { HttpException };
