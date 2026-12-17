import { BadRequestException, PipeTransform } from '@nestjs/common';
import { z, ZodType } from 'zod';
import { isValidDateOnly } from './dates';

/** Validate a body/query with a Zod schema: @Body(new ZodPipe(schema)) body: z.infer<typeof schema>. */
export class ZodPipe<T extends ZodType> implements PipeTransform {
  constructor(private schema: T) {}
  transform(value: unknown): z.infer<T> {
    const r = this.schema.safeParse(value);
    if (!r.success) {
      const msg = r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
      throw new BadRequestException(msg);
    }
    return r.data;
  }
}

/** Common field validators. Money/liters are accepted as string or number and kept as strings (decimal-safe). */
export const zDec = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^-?\d+(\.\d+)?$/.test(v), 'must be a number');
export const zDecPos = zDec.refine((v) => Number(v) > 0, 'must be greater than 0');
export const zDecNonNeg = zDec.refine((v) => !v.startsWith('-'), 'cannot be negative');
export const zDate = z.string().refine(isValidDateOnly, 'date must be a valid YYYY-MM-DD');
export const zId = z.string().uuid();
export const zOptStr = z.string().trim().optional().nullable().transform((v) => (v ? v : null));
