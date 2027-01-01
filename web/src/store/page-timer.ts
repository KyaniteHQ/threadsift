export function after(ms: number, run: () => void): () => void {
  const timer = window.setTimeout(run, ms);

  return () => {
    window.clearTimeout(timer);
  };
}
