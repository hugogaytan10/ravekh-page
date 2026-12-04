export const isPastExpirationDate = (value?: string | null, today = new Date()) => {
  if (!value) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return false;
  return date < new Date(today.getFullYear(), today.getMonth(), today.getDate());
};

