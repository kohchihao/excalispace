/** The snippet with the first match in bold. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const at = text.toLowerCase().indexOf(query);
  if (at < 0 || !query) return <span className="hit-snippet">{text}</span>;
  return (
    <span className="hit-snippet">
      {text.slice(0, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </span>
  );
}
