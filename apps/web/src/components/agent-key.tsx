'use client';
import { startTransition, useActionState, type FormEvent } from 'react';
import { makeAgentKey, makeAssignmentKey } from '../app/actions.ts';

const ask = 'Complete the task in the QMS server: read the task, read its content, then submit one proposal. If it is refused, correct it and submit again. Then stop.', askAssignment = 'Work on the assignment in the QMS server. Start with get_project and follow its rules. Prepare what the change needs, ask what you do not know, and submit your work for review. Then stop.';

export function AgentKey({ taskId, name, again, assignment }: { taskId: string; name: string; again: boolean; assignment?: boolean }) {
  const [state, dispatch, pending] = useActionState(assignment ? makeAssignmentKey : makeAgentKey, {});
  const onSubmit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const data = new FormData(e.currentTarget); startTransition(() => dispatch(data)); };
  return (
    <>
      {state.made && again && (
        <div className="notice">
          <p><strong>This key is shown only once.</strong> {assignment ? 'Anyone who has it can read the records of this product and prepare work in your name.' : 'Anyone who has it can read this task and answer it.'}</p>
          <ol>
            <li>In an empty folder on your computer, connect Claude Code:<pre>{`claude mcp add --transport http ${name} ${state.made.address} --header "Authorization: Bearer ${state.made.key}"`}</pre></li>
            <li>In the same folder, start it with permission to use only this connection:<pre>{`claude --allowedTools "mcp__${name}"`}</pre></li>
            <li>Ask it:<pre>{assignment ? askAssignment : ask}</pre></li>
            <li>Reload this page when it is finished. Then disconnect it:<pre>{`claude mcp remove ${name}`}</pre></li>
          </ol>
          <details>
            <summary>Connect another MCP client (such as Antigravity)</summary>
            <p className="soft">Use the HTTP MCP server URL and header below, and remove the server after finishing.</p>
            <pre>{JSON.stringify({ mcpServers: { [name]: { serverUrl: state.made.address, headers: { Authorization: `Bearer ${state.made.key}` } } } }, null, 2)}</pre>
          </details>
        </div>
      )}
      <form action={dispatch} onSubmit={onSubmit}>
        <input type="hidden" name="taskId" value={taskId} />
        {state.error && <p role="alert" className="error">{state.error}</p>}
        <button className={again ? 'quiet' : ''} disabled={pending}>{pending ? 'Working…' : again ? 'Make a new key and end this one' : 'Make key'}</button>
      </form>
    </>
  );
}
