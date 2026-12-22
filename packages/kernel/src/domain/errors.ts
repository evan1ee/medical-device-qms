export type ErrorKind = 'rule' | 'forbidden' | 'not_found';

/** A refusal the user can understand. `rule` names the invariant when there is one. */
export class DomainError extends Error {
  readonly kind: ErrorKind;
  readonly rule: string | undefined;
  constructor(message: string, options: { kind?: ErrorKind; rule?: string } = {}) {
    super(message);
    this.name = 'DomainError';
    this.kind = options.kind ?? 'rule';
    this.rule = options.rule;
  }
}

export function ensure(condition: unknown, message: string, rule?: string): asserts condition {
  if (!condition) throw new DomainError(message, rule ? { rule } : {});
}

export function found<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) throw new DomainError(`${what} not found`, { kind: 'not_found' });
  return value;
}
