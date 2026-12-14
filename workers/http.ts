export async function boundedJson(request: Request, limit: number): Promise<
  { value: unknown } | { error: 'invalid_body' | 'payload_too_large' }
> {
  const declared = request.headers.get('content-length');
  if (declared !== null && Number(declared) > limit) return { error: 'payload_too_large' };
  const reader = request.body?.getReader();
  if (!reader) return { error: 'invalid_body' };
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        void reader.cancel().catch(() => undefined);
        return { error: 'payload_too_large' };
      }
      text += decoder.decode(value, { stream: true });
    }
    return { value: JSON.parse(text + decoder.decode()) };
  } catch {
    return { error: 'invalid_body' };
  } finally {
    reader.releaseLock();
  }
}
