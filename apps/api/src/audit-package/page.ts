import { softwareVersion } from '../version.ts';
import { escaped } from '@qms/documents';
import { decisionsOf } from '@qms/change';
import type { Json } from '@qms/kernel';
import { marketOf } from '@qms/product';
import type { Entry, Gathered, QualityRecord, Released, Request } from './gather.ts';
import { fieldName, pathNames, taskNames, typeName } from './labels.ts';

export type Paths = { files: Map<string, string>; missing: Map<string, string>; signaturePages: Map<string, string>; pdfs: Map<string, string>; signed: Map<string, string> };
export type Listed = { path: string; sha256: string; size: number };
type Made = { at: Date; by: string };

const time = (d: Date | string | null) => (d ? `${new Date(d).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '–');
const text = (t: string) => (t.trim() ? escaped(t).replaceAll('\n', '<br>') : '–');
const words = (code: string) => (code[0] ?? '').toUpperCase() + code.slice(1).replaceAll('_', ' ');
const by = (name: string, actingFor: string | null) => escaped(name) + (actingFor ? ` for ${escaped(actingFor)}` : '');
const table = (head: string[], rows: string[][]) => (rows.length ? `<div class="scroll"><table><thead><tr>${head.map((h) => `<th>${escaped(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p>None.</p>');
const details = (rows: (readonly [string, string])[]) => `<dl>${rows.map(([k, v]) => `<div><dt>${escaped(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
const section = (id: string, title: string, body: string) => `<section id="${id}"><h2>${escaped(title)}</h2>${body}</section>`;
const link = (path: string, name: string) => `<a href="${escaped(path.split('/').map(encodeURIComponent).join('/'))}">${escaped(name)}</a>`;

/** Ids and hashes that the exact copy under "signed" holds. Showing them here would only distract. */
const skipped = new Set(['id', 'itemId', 'revisionId', 'recordId', 'userId', 'changeRequestId', 'planRevisionId', 'basis', 'hash', 'planHash', 'seenHash', 'outputHash', 'blockId', 'actionId']);
/** Fields that hold one of a fixed list of codes. Any other text is shown exactly as written. */
const codes = new Set(['applicability', 'classification', 'triggerType', 'result', 'disposition', 'view', 'newHazards', 'effect', 'report']);
const isId = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function value(v: Json, names: Map<string, string>, field = ''): string {
  if (v === null || v === '') return '–';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'string') return isId.test(v) ? escaped(names.get(v) ?? v) : codes.has(field) ? escaped(words(v)) : text(v);
  if (typeof v !== 'object') return String(v);
  if (!Array.isArray(v)) return details(Object.entries(v).filter(([k]) => !skipped.has(k)).map(([k, x]) => [fieldName(k), value(x, names, k)]));
  if (v.length === 0) return '–';
  if (!v.every((x) => x !== null && typeof x === 'object' && !Array.isArray(x))) return `<ul>${v.map((x) => `<li>${value(x, names, field)}</li>`).join('')}</ul>`;
  const rows = v as { [k: string]: Json }[], columns = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !skipped.has(k));
  return table(columns.map(fieldName), rows.map((r) => columns.map((k) => value(r[k] ?? null, names, k))));
}

/** The content as a reader needs it. The exact stored content is in the copy under "signed". */
function readable(type: string, content: Json): { [field: string]: Json } {
  const c = { ...(content as { [field: string]: Json }) };
  if (type === 'documents.document') { const { texts: _, ...rest } = c; return rest; } // The PDF shows them.
  if (type === 'design.review') { const { actions: _, ...rest } = c; return { ...rest, reviewed: (c.reviewed as { key: string; label: string }[]).map((r) => `${r.key} ${r.label}`), participants: (c.participants as { userId: string; role: string }[]).map((p) => ({ person: p.userId, role: p.role })) }; }
  if (type === 'verification.test') {
    const checks = c.checks as { key: string }[], results = c.results as { sample: string; entries: { [field: string]: Json }[] }[];
    return { ...c, results: results.flatMap((r) => r.entries.map((e, i) => ({ sample: r.sample, requirement: checks[i]!.key, ...e }))) };
  }
  return c;
}
const same = (a: Json | undefined, b: Json | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function entry(p: Released, e: Entry, g: Gathered, paths: Paths): string {
  const content = readable(e.type, e.content), before = e.previous && readable(e.type, e.previous.content), pdf = paths.pdfs.get(`${p.id} ${e.revisionId}`), copy = paths.signed.get(e.revisionId);
  const fields = [...new Set([...Object.keys(content), ...Object.keys(before ?? {})])].filter((k) => !skipped.has(k));
  const help = g.help.filter((h) => h.revisionId === e.revisionId);
  return `<article><h4>${escaped(`${e.key} ${e.label}`)}: ${escaped(typeName(e.type))}, ${e.action === 'withdraw' ? 'withdrawn' : before ? `replaces ${escaped(e.previous!.label)}` : 'new'}</h4>
    ${e.reason ? `<p>Reason: ${text(e.reason)}</p>` : ''}
    <p class="small">${pdf ? `${link(pdf, 'Signed PDF')} · ` : ''}${copy ? `${link(copy, 'Exact signed content')} · ` : ''}Content hash ${escaped(e.signed.contentHash)}</p>
    ${table(['Field', before ? `Revision ${e.label}` : 'Content', ...(before ? [`Before, revision ${e.previous!.label}`] : [])], fields.map((k) => [escaped(fieldName(k)), value(content[k] ?? null, g.names, k), ...(before ? [same(content[k], before[k]) ? '<span class="soft">Same</span>' : `<strong>Changed.</strong> ${value(before[k] ?? null, g.names, k)}`] : [])]))}
    ${e.signed.links.length ? `<h5>Links</h5>${table(['Relation', 'Record', 'Checked against', 'Reason'], e.signed.links.map((l) => { const live = e.links.find((x) => x.type === l.type && x.upstreamKey === l.upstreamKey); return [escaped(words(l.type)), escaped(l.upstreamKey), escaped((l.assessedRevisionId && g.names.get(l.assessedRevisionId)) ?? '–'), live && live.lastAssessment?.hash === l.assessedHash ? text(live.rationale ?? '') : 'Checked again after signing; see the audit trail']; }))}` : ''}
    ${e.signed.evidence?.length ? `<h5>Evidence it relies on</h5>${table(['Record', 'Reason'], e.signed.evidence.map((l) => { const live = e.evidence.find((x) => x.recordId === l.recordId); return [escaped(l.recordKey), live && live.assessedHash === l.assessedHash ? text(live.rationale ?? '') : 'Checked again after signing; see the audit trail']; }))}` : ''}
    ${e.fileIds.length ? `<h5>Files</h5><ul>${e.fileIds.map((id) => `<li>${fileName(id, g, paths)}</li>`).join('')}</ul>` : ''}
    ${e.source ? `<h5>Imported from</h5>${value(JSON.parse(JSON.stringify(e.source)) as Json, g.names)}` : ''}
    ${e.facts.length ? `<h5>Calculated by the system when this package was made</h5>${details(e.facts.map((f) => [f.label, text(f.value)]))}` : ''}
    ${help.length ? `<h5>AI help</h5><ul>${help.map((h) => `<li>${helpText(h)}</li>`).join('')}</ul>` : ''}</article>`;
}
const helpText = (h: Gathered['help'][number]) => `${escaped(h.tool)}${h.use ? `: ${text(h.use)}` : ''}. ${h.assignment ? 'Accepted by' : h.task ? `Suggestion ${h.task.suggestion} of ${escaped(h.task.key)}, accepted${h.task.edited ? ' with changes' : ''} by` : 'Declared by'} ${escaped(h.byName)}, ${time(h.at)}`;
function fileName(id: string, g: Gathered, paths: Paths): string {
  const f = g.files.find((x) => x.id === id)!, path = paths.files.get(id), name = `${f.key} ${f.name}`, mark = f.unchecked ? ' <strong>not checked for malware</strong>' : '';
  // Only these open safely from a folder. Anything else is named, so that nobody runs it by a click.
  return path ? (/\.(pdf|png|jpe?g)$/i.test(path) ? link(path, name) : `${escaped(name)} <span class="soft">(${escaped(path)})</span>`) + mark : `${escaped(name)} <strong>not included: ${escaped(paths.missing.get(id) ?? '')}</strong>`;
}
const signatures = (all: { signerName: string; actingForName: string | null; meaning: string; approvalFunction: string | null; signedAt: Date; counts: boolean }[]) => table(['Name', 'Meaning', 'Time', 'Applies to'], all.map((x) => [by(x.signerName, x.actingForName), escaped(words(x.meaning) + (x.approvalFunction ? ` for ${words(x.approvalFunction)}` : '')), time(x.signedAt), x.counts ? 'The content shown here' : 'Earlier content, no longer counts']));

function released(p: Released, g: Gathered, paths: Paths): string {
  const manifest = paths.signed.get(p.id)!;
  return `<h3 id="package-${p.number}">Package ${p.number}: ${escaped(p.title)}</h3>
    ${details([['Released', time(p.releasedAt)], ['Signature page', link(paths.signaturePages.get(p.id)!, 'PDF')], ['Signed hash', `${escaped(p.manifestHash)}<br>${link(manifest, 'Exact signed list')}`]])}
    <h4>Signatures</h4>${signatures(p.signatures)}${p.entries.map((e) => entry(p, e, g, paths)).join('')}`;
}
function record(r: QualityRecord, g: Gathered, paths: Paths): string {
  return `<h3>${escaped(r.record.key)}: ${escaped(typeName(r.record.type))}${r.record.cancelledAt ? ', cancelled' : ''}</h3>${r.versions.map((v) => `<article><h4>Version ${v.number}, ${v.status === 'complete' ? 'signed' : 'not signed'}</h4>
    <p class="small">${link(paths.signed.get(v.id)!, 'Exact content')} · Content hash ${escaped(v.contentHash)}</p>
    ${v.correctionReason ? `<p>Reason for the correction: ${text(v.correctionReason)}</p>` : ''}
    ${table(['Field', 'Content'], Object.entries(readable(r.record.type, v.content)).filter(([k]) => !skipped.has(k)).map(([k, x]) => [escaped(fieldName(k)), k === 'fileIds' ? ((x as string[]).map((id) => fileName(id, g, paths)).join('<br>') || '–') : value(x, g.names, k)]))}
    <h5>Signatures</h5>${signatures(v.signatures)}</article>`).join('')}`;
}

function request(r: Request, g: Gathered): string {
  const answers = [[r.questions.settings, r.answers.settings], [r.questions.administrative, r.answers.administrative], ...r.questions.major.map((q, i) => [q, r.answers.major[i]!] as const)] as const;
  return `<h3>${escaped(r.key)}: ${escaped(r.title)}</h3>${details([['What should change', text(r.description)], ['Why', text(r.reason)], ['NCR, CAPA or complaint', text(r.origin)], ...(r.replayOf ? [['Replay of', text(r.replayOf)] as const] : []), ...(r.preparedByName ? [['Prepared by', escaped(r.preparedByName)] as const] : []), ...(r.responsibleId ? [['Responsible', escaped(g.names.get(r.responsibleId) ?? 'Unknown')] as const] : []), ...(r.plannedOn ? [['Planned completion', escaped(r.plannedOn)] as const] : []), ['Submitted by', `${escaped(g.names.get(r.submittedBy!) ?? 'Unknown')}, ${time(r.submittedAt)}`], ...(r.mergedInto ? [['Merged into', escaped(r.mergedInto.key)] as const] : [])])}
    ${r.affected.length ? `<h4>Affected records it named</h4>${table(['Record', 'Revision', 'Expected', 'What changes'], r.affected.map((a) => [escaped(a.key), escaped(a.label), a.changes ? 'Will change' : 'May be affected', text(a.note)]))}` : ''}
    <h4>Classification</h4>${table(['Question', 'Answer'], answers.map(([q, a]) => [text(q), escaped(words(a))]))}<p>Lowest path from these answers: ${escaped(pathNames[r.minimumPath]!)}</p>
    <h4>Decisions at triage</h4>${table(['Time', 'Person', 'Decision', 'Reason'], [...r.decisions].reverse().map((d) => [time(d.decidedAt), by(g.names.get(d.decidedBy) ?? 'Unknown', d.actingForName), escaped(words(d.decision) + (d.path ? `, ${pathNames[d.path]!.toLowerCase()} path` : '') + (d.safetyCase ? `, urgent: safety case ${d.safetyCase}` : '')), text(d.reason)]))}`;
}

const contentOf = (v: Json | null) => (v as { content?: { [field: string]: Json } } | null)?.content;
function people(g: Gathered): string {
  const [main] = g.requests, rows: { at: Date; who: string; what: string }[] = [], add = (at: Date, who: string, what: string) => rows.push({ at, who, what: escaped(what) });
  for (const r of g.requests) {
    add(r.submittedAt, escaped(g.names.get(r.submittedBy!) ?? 'Unknown'), `Submitted ${r.key}`);
    for (const d of r.decisions) add(d.decidedAt, by(g.names.get(d.decidedBy) ?? 'Unknown', d.actingForName), `Triage of ${r.key}: ${words(d.decision).toLowerCase()}${d.path ? `, ${pathNames[d.path]!.toLowerCase()} path` : ''}${d.safetyCase ? `, urgent: safety case ${d.safetyCase}` : ''}`);
  }
  const meaning = (x: { meaning: string; approvalFunction: string | null }) => words(x.meaning) + (x.approvalFunction ? ` for ${words(x.approvalFunction)}` : '');
  for (const p of g.released) for (const x of p.signatures) if (x.counts) add(x.signedAt, by(x.signerName, x.actingForName), `${meaning(x)}: package ${p.number}, ${p.title}`);
  for (const r of [...g.tests, ...g.reviews]) for (const v of r.versions) for (const x of v.signatures) if (x.counts) add(x.signedAt, by(x.signerName, x.actingForName), `${meaning(x)}: ${typeName(r.record.type).toLowerCase()} ${r.record.key}, version ${v.number}`);
  for (const a of g.approvals) for (const x of a.signatures) add(x.signedAt, by(x.signerName, x.actingForName), `${meaning(x)}: evidence ${a.key}, ${a.title}`);
  for (const a of g.audit) {
    if (a.action === 'package released') add(a.at, escaped(a.actorName), `Released ${g.names.get(a.objectId) ?? 'a package'}`);
    // Both are part of a record's content, so the audit trail knows when they were made.
    for (const [field, what] of [['firstView', 'Gave the first view on the authorities'], ['bodyDecision', 'Decided on the authorities']] as const) {
      const now = contentOf(a.after)?.[field] ?? null;
      if (now !== null && !same(now, contentOf(a.before)?.[field])) add(a.at, escaped(a.actorName), what);
    }
  }
  for (const a of main.actions) if (a.finished) add(a.finished.at, escaped(a.finished.byName), `Finished: ${a.text}`);
  if (main.closed) add(main.closed.at, by(main.closed.byName, main.closed.actingForName), 'Closed the change');
  return table(['Time', 'Person', 'What'], rows.sort((a, b) => a.at.getTime() - b.at.getTime()).map((r) => [time(r.at), r.who, r.what]));
}

const told = { none: 'Does not have to be told', before: 'Must be told before the release', after: 'Must be told after the release' };
function overview(g: Gathered): string {
  const [main] = g.requests, { plan, review, decision: d } = g, body = d?.bodyDecision;
  const start = d && ({ release: 'With the release', date: 'From a date: ', lot: 'From a lot: ', condition: 'When: ', '': '–' }[d.start.from] + d.start.value);
  const old = d && ([['in stock', d.stock], ['in work', d.inWork], ['in the field', d.inField]] as const).map(([where, x]) => `Parts ${where}: ${x.effect === 'affected' ? 'affected' : 'not affected'}${x.note ? `. ${text(x.note)}` : ''}`).join('<br>');
  return details([
    ['What changed', text(plan?.goal ?? main.description)], ['Why', g.requests.map((r) => text(r.reason)).join('<br>')], ['Path', escaped(main.path ? pathNames[main.path]! : '–')],
    ...(plan ? [['Effect on risk', text(plan.risk)] as const] : []), ...(review ? [['Why the evidence is enough', text(review.results)], ['Risk controls', text(review.controls)], ['Residual risk', text(review.residualRisk)]] as const : []),
    ...(d ? [['Applies', escaped(start!)], ['Older parts', old!]] as const : []),
    ...(body ? decisionsOf(body).map((m) => [`${marketOf(m.market)?.name ?? m.market}: ${marketOf(m.market)?.authority ?? 'the authority'}`, `${told[m.report]}: ${text(m.reason)}${m.answer ? `<br>Answer: ${text(m.answer)}` : ''}${m.later ? `<br>Due ${escaped(m.later.dueOn)}` : ''}<br>Decided by ${by(body.name, body.actingForName)}`] as const) : []),
  ]) + `<h3>Released and withdrawn records</h3>${table(['Record', 'Kind', 'Before', 'Now', 'Package'], g.released.flatMap((p) => p.entries.map((e) => [escaped(e.key), escaped(typeName(e.type)), escaped(e.action === 'withdraw' ? e.label : e.previous?.label ?? '–'), escaped(e.action === 'withdraw' ? 'Withdrawn' : e.label), `<a href="#package-${p.number}">${p.number}</a>`])))}`;
}

/** The activities that the procedures asked for, as Gate 1 signed them, and what came of them. */
function activities(a: NonNullable<Gathered['assessment']>): string {
  return `<p>Worked out from the rules of the released procedures. Confirmed by ${escaped(a.byName ?? 'Unknown')}, ${time(a.at)}. Hash <span class="small">${escaped(a.hash ?? '')}</span></p>${a.activities.map((x) => { const o = a.outcomes.find((y) => y.activity === x.id); return `<article><h4>${escaped(x.title)}: ${x.state === 'required' ? 'required' : 'not applicable'}</h4>${details([
    ['Why', text(x.justification)], ['Asked for by', escaped(`${x.source.number} ${x.source.title}, revision ${x.source.revision}, section ${x.source.section}`)], ['Responsible', text(x.role)], ['Evidence', text(x.evidence)], ['Finished when', text(x.completion)], ...(x.decision ? [['Decided by', `${escaped(x.decision.name)}: ${text(x.decision.reason)}`] as const] : []),
    ...(x.state === 'required' ? [['Outcome', o ? `${text(o.text)}<br>Records: ${escaped(o.evidence.join(', '))}<br>${escaped(o.byName)}, ${time(o.at)}` : '<strong>None</strong>'] as const] : [])])}</article>`; }).join('')}`;
}
/** What an agent was asked, what it read, and what people decided on its work. */
function assignments(g: Gathered): string {
  return g.assignments.map((a) => `<h3>${escaped(a.key)}: work of an agent</h3>${details([['Request', text(a.objective)], ['Requested by', `${escaped(a.requestedByName)}, ${time(a.requestedAt)}`], ['First assessment', text(a.firstAssessment)], ['State', escaped(words(a.status))]])}
    ${a.questions.length ? `<h4>Questions</h4>${table(['Question', 'Answer'], a.questions.map((q) => [text(q.question), q.answer ? `${text(q.answer)}<br>${escaped(q.answeredByName ?? '')}, ${time(q.answeredAt)}` : '<strong>None</strong>']))}` : ''}
    ${a.prepared.map((p) => `<article><h4>Prepared record ${p.number}, ${escaped(p.name)}${p.target ? ` ${escaped(p.target.key)}` : ''}: ${p.replacedBy ? `replaced by ${p.replacedBy}` : p.decision ? { rejected: 'rejected', accepted: 'accepted', edited: 'accepted with changes' }[p.decision.decision] : 'not decided'}</h4>${p.decision ? `<p>Decided by ${escaped(p.decision.byName)}, ${time(p.decision.at)}.${p.decision.reason ? ` Reason: ${text(p.decision.reason)}` : ''}${p.decision.reassessment ? ` Assessment after later changes: ${text(p.decision.reassessment)}` : ''}</p>` : ''}
      ${table(['Field', 'Prepared', ...(p.decision?.decision === 'edited' ? ['As accepted'] : [])], Object.entries(p.content).map(([k, v]) => [escaped(fieldName(k)), text(v ?? ''), ...(p.decision?.decision === 'edited' ? [text(p.decision.content?.[k] ?? '')] : [])]))}
      ${table(['Claim', 'Source'], p.claims.map((c) => [text(c.text), c.source ? escaped(c.source) : '<strong>None</strong>']))}${p.assumptions.length ? `<h5>Assumptions</h5><ul>${p.assumptions.map((x) => `<li>${text(x)}</li>`).join('')}</ul>` : ''}</article>`).join('')}
    <h4>Everything it did</h4>${table(['Time', 'Tool', 'Read', 'Wrote', 'Outcome'], a.calls.map((c) => [time(c.at), escaped(c.tool), escaped(c.reads.map((r) => `${r.key} ${r.label}`).join(', ')) || '–', escaped(c.wrote.join(', ')) || '–', escaped(words(c.outcome)) + (c.message ? `: ${text(c.message)}` : '')]))}`).join('');
}

function ai(g: Gathered): string {
  const tasks = g.tasks.map((t) => `<h3>${escaped(t.key)}: ${escaped(taskNames[t.type] ?? t.type)}</h3>${details([
    ['Goal', text(t.goal)], ['Prepared by', `${escaped(t.createdByName)}, ${time(t.createdAt)}`], ['Records given to the agent', escaped(t.records.map((r) => r.key).join(', ')) || 'None'], ['Hash of what the agent got', escaped(t.snapshotHash)],
    ...(t.proposal ? [['Agent, as it named itself', `${escaped(t.proposal.agent)}, ${escaped(t.proposal.model)}`], ['Extra sources, as it named them', text(t.proposal.extraSources.join('\n'))], ['Received', `${time(t.proposal.receivedAt)}, ${t.proposal.receivedVia === 'mcp' ? 'through the direct connection' : `from a file by ${escaped(t.proposal.receivedByName)}`}`], ['Open questions of the agent', text(t.proposal.openQuestions.join('\n'))]] as const : []),
  ])}${t.suggestions.map((x) => `<article><h4>Suggestion ${x.number}${x.target ? ` for ${escaped(x.target)}` : ''}: ${x.decision ? { rejected: 'rejected', accepted: 'accepted', edited: 'accepted with changes' }[x.decision.decision] ?? escaped(x.decision.decision) : 'not decided'}</h4>
    ${x.decision ? `<p>Decided by ${escaped(x.decision.byName)}, ${time(x.decision.at)}.${x.decision.reason ? ` Reason: ${text(x.decision.reason)}` : ''}${x.decision.reassessment ? ` Assessment after later changes: ${text(x.decision.reassessment)}` : ''}${x.decision.checkedUnsourced ? ' The person confirmed that they checked what has no source.' : ''}</p>` : ''}
    ${table(['Field', 'Suggested', ...(x.decision?.decision === 'edited' ? ['As accepted'] : [])], Object.entries(x.content).map(([k, v]) => [escaped(fieldName(k)), text(v ?? ''), ...(x.decision?.decision === 'edited' ? [text(x.decision.content?.[k] ?? '')] : [])]))}
    ${x.claims.length ? `<h5>Claims</h5>${table(['Claim', 'Source'], x.claims.map((c) => [text(c.text), c.source ? escaped(c.source) : '<strong>None</strong>']))}` : ''}${x.assumptions.length ? `<h5>Assumptions</h5><ul>${x.assumptions.map((a) => `<li>${text(a)}</li>`).join('')}</ul>` : ''}</article>`).join('')}`).join('');
  return `<p>AI only suggests. A person decided on every suggestion that was used, and approved every record.</p>
    <h3>Use in released records</h3>${table(['Record', 'Help'], g.help.map((h) => [escaped(h.record), helpText(h)]))}${assignments(g)}${tasks}<p>Cancelled tasks: ${g.cancelledTasks}. Tasks without an answer: ${g.unansweredTasks}.</p>`;
}

const style = `body{font:15px/1.5 system-ui,sans-serif;color:#1a1a1a;max-width:1100px;margin:0 auto;padding:24px 20px 80px} h1{font-size:26px;line-height:1.25} h2{font-size:21px;margin:44px 0 12px;padding-top:12px;border-top:2px solid #222} h3{font-size:17px;margin:28px 0 8px} h4{font-size:15px;margin:18px 0 6px} h5{font-size:13px;margin:14px 0 4px}
  a{color:#0b4f8a} .scroll{overflow-x:auto} table{border-collapse:collapse;width:100%;margin:0 0 12px} th,td{border:1px solid #bbb;padding:5px 8px;text-align:left;vertical-align:top;overflow-wrap:break-word} th{background:#f0f0f0} td table{margin:0;font-size:13px} dl{margin:0 0 12px} dl div{display:flex;gap:16px;padding:3px 0} dt{flex:0 0 200px;color:#555} dd{margin:0;min-width:0;overflow-wrap:anywhere} td dt{flex-basis:110px}
  article{border-left:3px solid #ccc;padding-left:16px;margin:18px 0} .small{font-size:12.5px;overflow-wrap:anywhere} .soft{color:#666} .test{background:#b00020;color:#fff;padding:8px 12px;font-weight:bold} nav ul{columns:2;padding-left:20px} code{overflow-wrap:anywhere}
  @media(max-width:600px){dl div{display:block} nav ul{columns:1}} @media print{body{max-width:none;padding:0} a{color:inherit}}`;
/** Nothing on these pages can run or load anything, whatever the records contain. */
const html = (title: string, test: boolean, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width"><title>${escaped(title)}</title><style>${style}</style></head>
<body>${test ? '<p class="test">TEST, not an official record</p>' : ''}<h1>${escaped(title)}</h1>${body}</body></html>
`;

export function startPage(g: Gathered, paths: Paths, listed: Listed[], made: Made): string {
  const [main] = g.requests;
  const sections: [string, string, string][] = [
    ['overview', 'The change in short', overview(g)],
    ['people', 'Who did what', people(g)],
    ['facts', 'Facts to know when you judge this change', `<p>The system lists these. It does not judge whether the evidence is enough.</p><ul>${[...g.facts, ...[...paths.missing].map(([id, why]) => `${g.names.get(id)} is not included: ${why}.`)].map((f) => `<li>${text(f)}</li>`).join('')}</ul>`],
    ['requests', g.requests.length > 1 ? 'Change Requests' : 'Change Request', g.requests.map((r) => request(r, g)).join('')],
    ...(g.assessment ? [['activities', 'Activities that the procedures asked for', activities(g.assessment)] as [string, string, string]] : []),
    ['packages', 'Signed packages', g.released.map((p) => released(p, g, paths)).join('') + (g.notReleased.length ? `<h3>Not released</h3>${table(['Package', 'Title', 'Status'], g.notReleased.map((p) => [String(p.number), escaped(p.title), escaped(words(p.status))]))}` : '')],
    ['evidence', 'Tests and evidence', (g.tests.map((r) => record(r, g, paths)).join('') || '<p>None.</p>') + (g.approvals.length ? `<h3>Approvals of evidence</h3>${g.approvals.map((a) => `<h4>${escaped(a.key)}: ${escaped(a.title)}, ${escaped(a.status.replace('_', ' '))}</h4><p>Covers ${escaped(a.entries.map((e) => e.record.key).join(', '))}. Signed hash <span class="small">${escaped(a.manifestHash)}</span></p>${a.returnReason ? `<p>Returned: ${text(a.returnReason)}</p>` : ''}${signatures(a.signatures)}`).join('')}` : '')],
    ...(g.reviews.length ? [['reviews', 'Design reviews', g.reviews.map((r) => record(r, g, paths) + (r.actions.length ? `<h4>Actions</h4>${table(['Action', 'Blocks release', 'Outcome'], r.actions.map((a) => [text(a.text), a.blocking ? 'Yes' : 'No', a.closed ? `${text(a.closed.outcome)}<br>${escaped(a.closed.byName)}, ${time(a.closed.at)}` : '<strong>Open</strong>']))}` : '')).join('')] as [string, string, string]] : []),
    ['actions', 'Follow-up actions and closing', table(['Action', 'Owner', 'Due', 'Outcome'], main.actions.map((a) => [text(a.text) + (a.planned ? '' : ' (added outside the plan)'), escaped(g.names.get(a.ownerId) ?? 'Unknown'), escaped(a.dueOn), a.finished ? `${text(a.finished.outcome)}<br>${escaped(a.finished.byName)}, ${time(a.finished.at)}` : '<strong>Open</strong>'])) + `<p>${main.closed ? `Closed by ${by(main.closed.byName, main.closed.actingForName)}, ${time(main.closed.at)}${main.closed.note ? `: ${text(main.closed.note)}` : ''}` : 'Not closed yet.'}</p>`],
    ['ai', 'Use of AI', ai(g)],
    ['files', 'Files in this package', `<h3>Evidence files</h3>${table(['File', 'Description', 'Origin', 'SHA-256'], g.files.map((f) => [fileName(f.id, g, paths), text(f.description), text(f.origin), `<span class="small">${f.sha256}</span>`]))}
      <h3>All files</h3><p><code>SHA256SUMS.txt</code> lists the SHA-256 hash of every other file here, also of this page. Check them with <code>sha256sum -c SHA256SUMS.txt</code> in this folder, or one at a time in Windows with <code>certutil -hashfile "file name" SHA256</code>. The QMS keeps the hash of the whole ZIP file, so the company can confirm that a copy is the one it made.</p>
      <p>Files under <code>signed</code> hold the exact content that a hash was calculated from. The SHA-256 hash of such a file is the content hash shown on this page without its first three characters, <code>v1:</code>.</p>${table(['File', 'Bytes', 'SHA-256'], listed.map((f) => [escaped(f.path), String(f.size), `<span class="small">${f.sha256}</span>`]))}`],
  ];
  return html(`Audit package of ${main.key}: ${main.title}`, g.test, `${details([['State', main.closed ? 'Released and closed' : 'Released, not closed yet'], ['Made by', `${escaped(made.by)}, ${time(made.at)}, with version ${escaped(softwareVersion)} of the QMS`], ['Shows', 'The change as it was at that time. All times are UTC.']])}
    <nav><ul>${sections.map(([id, title]) => `<li><a href="#${id}">${escaped(title)}</a></li>`).join('')}<li>${link('audit-trail.html', 'Audit trail')}</li></ul></nav>${sections.map((x) => section(...x)).join('')}`);
}

/** Every entry of the audit trail about the records of this change. */
export function auditPage(g: Gathered): string {
  const named = (v: Json | null) => (v === null ? '' : text(JSON.stringify(v, null, 1).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => g.names.get(id) ?? id)));
  const [main] = g.requests;
  return html(`Audit trail of ${main.key}`, g.test, `<p>${link('index.html', 'Back to the start page')}. Everything recorded about the requests, packages, records, evidence, files and AI tasks of this change, oldest first. It includes earlier entries of the same records. Known ids are replaced by numbers and names.</p>
    ${table(['Entry', 'Time', 'Person or system', 'Action', 'About', 'Reason', 'Before', 'After'], g.audit.map((a) => [a.id, time(a.at), escaped(a.actorName), escaped(a.action), escaped(g.names.get(a.objectId) ?? a.objectType), text(a.reason ?? ''), `<div class="small">${named(a.before)}</div>`, `<div class="small">${named(a.after)}</div>`]))}`);
}
