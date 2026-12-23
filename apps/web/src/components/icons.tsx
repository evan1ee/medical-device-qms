/** Small line icons. They always stand beside words, so they are hidden from screen readers. */
const paths = {
  dot: <circle cx="8" cy="8" r="5.25" />,
  progress: <><circle cx="8" cy="8" r="5.25" /><path d="M8 2.75a5.25 5.25 0 0 1 0 10.5z" fill="currentColor" stroke="none" /></>,
  clock: <><circle cx="8" cy="8" r="6" /><path d="M8 4.75V8l2.25 1.5" /></>,
  check: <path d="m3.25 8.5 3 3 6.5-7" />,
  cross: <path d="m4 4 8 8m0-8-8 8" />,
  alert: <><path d="M8 2.25 14.25 13H1.75z" /><path d="M8 6.5v3m0 1.75v.01" /></>,
  ai: <path d="M8 2v3.5M8 10.5V14M2 8h3.5m5 0H14M4.25 4.25l1.75 1.75m4 4 1.75 1.75m0-7.5L10 6m-4 4-1.75 1.75" />,
  lock: <><rect x="3.5" y="7" width="9" height="6.5" rx="1" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></>,
  menu: <path d="M2.5 4.5h11m-11 3.5h11m-11 3.5h11" />,
};
export type IconName = keyof typeof paths;
export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
