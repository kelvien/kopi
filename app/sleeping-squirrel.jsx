export default function SleepingSquirrel({ sleepStroke = '#98735a' }) {
  return (
    <g>
      <g stroke="#5b2915" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M116 69c13-6 15 11-4 14" fill="none" />
        <path d="M73 63h46c-2 22-9 29-23 29S75 85 73 63Z" fill="#fbeacb" />
        <ellipse cx="96" cy="63" rx="23" ry="7" fill="#fbeacb" />
      </g>
      <g className="sleeping-squirrel__tail">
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
      <g fill="none" stroke={sleepStroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path className="sleeping-squirrel__z" d="M77 39h5l-5 5h5" />
        <path className="sleeping-squirrel__z sleeping-squirrel__z--late" d="M87 31h6l-6 6h6" />
      </g>
    </g>
  );
}
