import glyphs from './handwriting-font.json';

// Single-line EMS Allure glyphs, rather than outlines, follow the path of a pen.
// Font source and SIL Open Font License: public/fonts/handwriting-OFL.txt.
export default function HandwrittenGreeting({ children, ready = true }) {
  let ink = 0;
  let top = 800;
  let bottom = -200;
  const words = children.split(/\s+/).filter(Boolean).map((text) => {
    const characters = Array.from(text);
    if (characters.some((character) => !glyphs[character])) return { text };
    let width = 0;
    let left = 0;
    let right = 0;
    const strokes = characters.flatMap((character) => {
      const [advance, path, bounds] = glyphs[character];
      const x = width;
      width += advance;
      left = Math.min(left, x + bounds[0]);
      right = Math.max(right, x + bounds[2]);
      top = Math.max(top, bounds[3]);
      bottom = Math.min(bottom, bounds[1]);
      return (path.match(/M[^M]+/g) ?? []).map((d) => {
        const start = ink;
        const weight = d.length;
        ink += weight;
        return { d, x, start, weight };
      });
    });
    return { text, left: left - 40, width: Math.max(width, right) - left + 80, strokes };
  });
  const duration = Math.min(5, Math.max(2.6, children.length * 0.11));

  return (
    <h1 className="greeting__text" aria-label={children} data-ready={ready}>
      {words.map((word, index) => word.strokes ? (
        <svg
          key={index}
          className="greeting__word"
          viewBox={`${word.left} ${-top - 30} ${word.width} ${top - bottom + 60}`}
          style={{ width: `${word.width / 1000}em` }}
          aria-hidden="true"
          focusable="false"
        >
          <g transform="scale(1 -1)">
            {word.strokes.map((stroke, strokeIndex) => (
              <path
                key={strokeIndex}
                d={stroke.d}
                transform={`translate(${stroke.x} 0)`}
                pathLength="1"
                style={{
                  '--stroke-delay': `${0.15 + duration * stroke.start / ink}s`,
                  '--stroke-duration': `${duration * stroke.weight / ink}s`,
                }}
              />
            ))}
          </g>
        </svg>
      ) : <span key={index} aria-hidden="true">{word.text}</span>)}
    </h1>
  );
}
