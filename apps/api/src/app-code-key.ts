import { z } from 'zod';

/** Encrypts the secrets of the apps for sign-in codes, because the database and its backups are in other hands (ADR-035). */
export const appCodeKey = z.string().refine((k) => /^[A-Za-z0-9+/]{43}=$/.test(k), 'needs 32 random bytes in base64').transform((k) => Buffer.from(k, 'base64'));
