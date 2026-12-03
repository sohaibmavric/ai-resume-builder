interface SharedResume {
  name: string;
  revisionNumber: number;
  ownerEmail: string | null;
  content: {
    summary: { text: string } | null;
    sections: Array<{ kind: string; title?: string }>;
  };
}

async function load(token: string, password?: string): Promise<SharedResume | null> {
  const qs = password ? `?password=${password}` : '';
  const res = await fetch(`http://localhost:5555/api/v1/share/${token}${qs}`, { cache: 'no-store' });
  if (!res.ok) return null;
  return res.json();
}

export default async function SharedResumePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ password?: string }>;
}) {
  const { token } = await params;
  const { password } = await searchParams;
  const resume = await load(token, password);

  if (!resume) {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <h1 className="text-xl font-semibold">This link is unavailable</h1>
        <p className="mt-2 text-sm text-slate-600">It may have expired, been revoked, or require a password.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold">{resume.name}</h1>
      {resume.ownerEmail ? <p className="text-sm text-slate-600">{resume.ownerEmail}</p> : null}
      {resume.content.summary ? (
        <section>
          <h2 className="text-sm font-semibold uppercase text-slate-500">Summary</h2>
          <div dangerouslySetInnerHTML={{ __html: resume.content.summary.text }} />
        </section>
      ) : null}
      <ul className="space-y-1 text-sm">
        {resume.content.sections.map((s, i) => (
          <li key={i}>{s.title ?? s.kind}</li>
        ))}
      </ul>
    </main>
  );
}
