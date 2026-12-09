/** نص استعلام من كائن: القيم الفارغة (نص فارغ أو null أو undefined) تُسقط، وما عداه يُكتب نصًا. */
export function toQuery(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  return search.toString();
}
