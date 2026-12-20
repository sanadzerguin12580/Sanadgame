import ar from '../ar';
import en from '../en';
import fr from '../fr';

function placeholders(value: string): string[] {
  return Array.from(value.matchAll(/\{\{\s*(\w+)\s*\}\}/g), (match) => match[1] ?? '').sort();
}

describe('translations', () => {
  const enKeys = Object.keys(en).sort();

  it('French has exactly the same keys as English', () => {
    expect(Object.keys(fr).sort()).toEqual(enKeys);
  });

  it('Arabic has exactly the same keys as English', () => {
    expect(Object.keys(ar).sort()).toEqual(enKeys);
  });

  it('has no empty values in any language', () => {
    for (const [language, table] of Object.entries({ en, fr, ar })) {
      for (const [key, value] of Object.entries(table)) {
        expect(`${language}.${key}:${String(value).trim().length > 0 ? 'ok' : 'EMPTY'}`).toBe(`${language}.${key}:ok`);
      }
    }
  });

  it('keeps the same interpolation placeholders in every language', () => {
    for (const key of enKeys as (keyof typeof en)[]) {
      const expected = placeholders(en[key]);
      expect({ key, placeholders: placeholders(fr[key]) }).toEqual({ key, placeholders: expected });
      expect({ key, placeholders: placeholders(ar[key]) }).toEqual({ key, placeholders: expected });
    }
  });

  it('translates the most important keys into Arabic and French', () => {
    expect(ar.tabChats).toBe('الدردشات');
    expect(fr.tabChats).toBe('Discussions');
    expect(ar.send).toBe('إرسال');
    expect(fr.send).toBe('Envoyer');
    expect(ar.webrtcUnavailableText).toContain('WebRTC');
    expect(fr.webrtcUnavailableText).toContain('WebRTC');
  });
});
