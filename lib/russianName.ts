const IRREGULAR: Record<string, string> = { лев: 'Льва', павел: 'Павла', пётр: 'Петра', петр: 'Петра', любовь: 'Любови', нинель: 'Нинель', рахиль: 'Рахили', ассоль: 'Ассоль' };

export function genitiveFirstName(name: string): string {
  const lower = name.toLowerCase();
  if (IRREGULAR[lower]) return IRREGULAR[lower];
  if (lower.endsWith('ия')) return `${name.slice(0, -1)}и`;
  if (/[йь]$/.test(lower)) return `${name.slice(0, -1)}я`;
  if (lower.endsWith('а')) return `${name.slice(0, -1)}${/[гкхжшщч]а$/.test(lower) ? 'и' : 'ы'}`;
  if (lower.endsWith('я')) return `${name.slice(0, -1)}и`;
  if (/[бвгджзклмнпрстфхцчшщ]$/.test(lower)) return `${name}а`;
  return name;
}

export const fromName = (name: string) => {
  const [first, ...rest] = name.split(' ');
  return [genitiveFirstName(first), ...rest].join(' ');
};
