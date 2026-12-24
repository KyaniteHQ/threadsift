const BOOKS = [0, 3, 1, 4, 2, 5, 7] as const;

export function Books() {
  return (
    <div className="books" aria-hidden="true">
      {BOOKS.map((topic) => (
        <i key={topic} data-topic={topic} />
      ))}
    </div>
  );
}
