/** What the server answered: its JSON, or its status and what it said was wrong. */
export async function answerOf<T>(
  response: Response,
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error =
      typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : response.statusText;

    return { ok: false, status: response.status, error };
  }

  return { ok: true, data: body as T };
}
