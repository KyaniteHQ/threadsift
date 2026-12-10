export function FieldHelp({
  id,
  help,
  reserve,
}: Readonly<{
  id: string;
  help: string | undefined;
  reserve?: ReadonlyArray<string> | undefined;
}>) {
  if (help === undefined) return null;

  const shown = (
    <p className="fld-help" id={id}>
      {help}
    </p>
  );

  if (reserve === undefined || reserve.length === 0) return shown;

  return (
    <div className="help-slot">
      {shown}
      {reserve.map((text) => (
        <p key={text} className="fld-help" aria-hidden="true">
          {text}
        </p>
      ))}
    </div>
  );
}
