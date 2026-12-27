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
  plus: <path d="M8 3v10M3 8h10" />,
  inbox: <><path d="M2.5 9 4 3.5h8L13.5 9v3.5h-11z" /><path d="M2.5 9H6l.75 1.5h2.5L10 9h3.5" /></>,
  box: <><path d="M8 2 13.5 5v6L8 14l-5.500-3V5z" /><path d="M2.5 5 8 8l5.500-3M8 8v6" /></>,
  pencil: <><path d="m3 13 .75-3L10.500 3.250l2.250 2.250L6 12.250z" /><path d="m9.250 4.500 2.250 2.250" /></>,
  shield: <path d="M8 2 13 4v4c0 3-2 5-5 6-3-1-5-3-5-6V4z" />,
  flask: <path d="M6 2.500h4M6.500 2.500V6L3.250 12a1 1 0 0 0 .9 1.500h7.700a1 1 0 0 0 .9-1.500L9.500 6V2.500" />,
  file: <><path d="M4 2.250h5L12.500 5.750v8h-8.500z" /><path d="M9 2.250v3.500h3.500M6 9h4.500M6 11.250h4.500" /></>,
  globe: <><circle cx="8" cy="8" r="5.75" /><path d="M2.25 8h11.5M8 2.250c2 1.750 2.750 3.500 2.750 5.750S10 12 8 13.750C6 12 5.250 10.250 5.250 8S6 4 8 2.250z" /></>,
  sliders: <><path d="M2.5 5h6m3.500 0h1.500M2.500 11H4m3.500 0h6" /><circle cx="10.250" cy="5" r="1.750" /><circle cx="5.750" cy="11" r="1.750" /></>,
  menu: <path d="M2.5 4.5h11m-11 3.5h11m-11 3.5h11" />,
};
export type IconName = keyof typeof paths;
export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
