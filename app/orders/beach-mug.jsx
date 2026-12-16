import SleepingSquirrel from '../sleeping-squirrel';

export default function BeachMug() {
  return (
    <svg className="beach-mug" width="300" viewBox="0 0 190 112" style={{ maxWidth: '100%', height: 'auto' }} aria-hidden="true" focusable="false">
      <circle cx="143" cy="35" r="13" fill="#eedab5" />
      <path d="M100 68l22-26 12 13 18-24 30 37Z" fill="#c9d6cf" />
      <path d="M8 68l20-20 14 11 16-15 22 24Z" fill="#d7e0d9" />
      <path d="M152 31l-6 8 3-2 3 2 3-2 3.5 2Z" fill="#f4f1ea" />
      <g fill="none" stroke="#7b9a91" strokeWidth="1.5" strokeLinecap="round">
        <path className="beach-mug__wave" d="M127 75q6-3 12 0t12 0 12 0m-25 6q5-2 10 0t10 0" />
        <path className="beach-mug__wave beach-mug__wave--offset" d="M16 77q6-3 12 0t12 0" />
      </g>
      <path d="M22 91c26-9 49-9 76-5 25 3 48-1 70 6-36 12-113 11-146-1Z" fill="#f3e7d2" />
      <g stroke="#71877a" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M53 85l7-43" fill="none" />
        <path d="M37 53q8-14 23-11 15 2 20 18-8-6-15-2-6-5-14-2-7-4-14-3Z" fill="#e1e9dd" />
        <path d="M51 56q3-9 9-14 5 7 5 16" fill="none" />
      </g>
      <SleepingSquirrel />
    </svg>
  );
}
