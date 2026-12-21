// One JSON object per line: easy to search in Jetway's logs.
export function log(msg: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), msg, ...fields }));
}
