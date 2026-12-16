export default function BeachMug() {
  return (
    <svg width="300" viewBox="0 0 190 112" style={{ maxWidth: '100%', height: 'auto' }} aria-hidden="true" focusable="false">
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
      <g stroke="#5b2915" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M116 69c13-6 15 11-4 14" fill="none" />
        <path d="M73 63h46c-2 22-9 29-23 29S75 85 73 63Z" fill="#fbeacb" />
        <ellipse cx="96" cy="63" rx="23" ry="7" fill="#fbeacb" />
      </g>
      <g className="beach-mug__tail">
        <path d="M96 60c12-6 6-15 10-25 4-11 20-12 25-2 6 11-8 20-14 12 1 10-4 16-12 19Z" fill="#5b2915" />
        <path d="M106 58c7-8 1-15 7-22 4-5 12-4 14 2 1 4-2 6-5 5 1-3-3-5-5-2-3 4 0 12-11 17Z" fill="#d58647" />
      </g>
      <path d="M90 62c-1-8 5-14 12-13 8 1 12 8 11 15-6 2-17 2-23-2Z" fill="#bc6b37" stroke="#5b2915" strokeWidth="2" />
      <g transform="rotate(-14 88 58)">
        <path d="M76 53c-3-10 4-14 9-5m6 0c4-8 11-6 9 5" fill="#d58647" stroke="#5b2915" strokeWidth="2" strokeLinejoin="round" />
        <ellipse cx="88" cy="58" rx="15" ry="10" fill="#5b2915" />
        <path d="M75 59c3-6 9-7 13-2 4-5 10-4 13 2 0 9-26 10-26 0Z" fill="#fff1d2" />
        <path d="M79 58q2 3 5 1m8 0q3 2 5-1" fill="none" stroke="#5b2915" strokeWidth="1.5" strokeLinecap="round" />
        <ellipse cx="88" cy="61" rx="1.7" ry="1.2" fill="#5b2915" />
      </g>
      <path d="M98 65q3-4 7-2 2 3-4 5" fill="#d58647" stroke="#5b2915" strokeWidth="1.5" strokeLinecap="round" />
      <g fill="none" stroke="#98735a" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path className="beach-mug__z" d="M77 39h5l-5 5h5" />
        <path className="beach-mug__z beach-mug__z--late" d="M87 31h6l-6 6h6" />
      </g>
    </svg>
  );
}
