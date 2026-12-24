import type { ReactNode } from 'react';
import { daysUntil, SOON_DAYS, tones, type Tone } from '../lib/status.ts';
import { Icon, type IconName } from './icons.tsx';

const icons: Record<Tone, IconName> = { neutral: 'dot', progress: 'progress', pending: 'clock', success: 'check', warning: 'alert', critical: 'cross' };

/** The one way a state is shown: an icon, a colour and always the words. */
export function StatusBadge({ code, tone = tones[code] ?? 'neutral', children }: { code: string; tone?: Tone; children: ReactNode }) {
  return <span className={`badge ${code} tone-${tone}`}><Icon name={icons[tone]} />{children}</span>;
}

/** The state of a listed record as an icon in its colour. The words stand beside it. */
export function StatusTile({ code }: { code: string }) {
  const tone = tones[code] ?? 'neutral';
  return <span className={`tile tone-${tone}`}><Icon name={icons[tone]} /></span>;
}

/** A due or expiry date. A finished task is never late. */
export function DeadlineIndicator({ on, done }: { on: string; done?: boolean }) {
  if (done || !on) return <>due {on}</>;
  const days = daysUntil(on), count = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
  if (days < 0) return <strong className="deadline late"><Icon name="alert" />late, was due {on} ({count(-days)} overdue)</strong>;
  if (days <= SOON_DAYS) return <strong className="deadline soon"><Icon name="clock" />{days === 0 ? `due today, ${on}` : `due ${on} (in ${count(days)})`}</strong>;
  return <span className="deadline">due {on}</span>;
}

const risks: Record<string, Tone> = { Acceptable: 'success', 'Not acceptable': 'critical', 'Not rated completely': 'pending' };
/** Whether a risk is acceptable, as the API determined it from the company's own Risk Plan. The screens never judge it. */
export function RiskBadge({ verdict }: { verdict: string }) {
  return <StatusBadge code={`risk-${verdict.toLowerCase().replaceAll(' ', '-')}`} tone={risks[verdict] ?? 'neutral'}>{verdict}</StatusBadge>;
}
export const riskFacts = ['Initial risk', 'Residual risk'];

/** One calculated value. A risk starts with its verdict, which is shown as a badge above its levels. */
export function FactValue({ label, value }: { label: string; value: string }) {
  if (!riskFacts.includes(label)) return <>{value}</>;
  const [verdict = '', ...levels] = value.split('\n');
  return <><RiskBadge verdict={verdict} />{levels.length > 0 && <span className="levels">{levels.join('\n')}</span>}</>;
}
/** Values that the system calculated, set apart from what people typed. */
export const factRows = (facts: { label: string; value: string }[]) => facts.map((f) => <div key={f.label} className={`fact ${riskFacts.includes(f.label) ? 'risk' : ''}`}><dt>{f.label}</dt><dd><FactValue label={f.label} value={f.value} /></dd></div>);

/** Marks what an AI wrote, so that it never reads like a decision. */
export const AiNote = ({ children }: { children?: ReactNode }) => <p className="ai-note"><StatusBadge code="ai" tone="neutral">AI suggestion</StatusBadge> {children ?? 'Not a decision. Nothing changes until a person accepts it.'}</p>;
