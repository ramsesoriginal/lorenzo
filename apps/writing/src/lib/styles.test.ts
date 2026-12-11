import { segmentsOf } from '@lorenzo/lorenzoscript-semilive-editor';
import { expect, test } from 'vitest';
import { STYLES, styleOfBlock, styleTarget, withStyle } from './styles';

test('a style wraps the block, changes its name, and Plain takes its lines away', () => {
  const source = 'One.\n\nAll things pass.\n\nThree.';
  const wrapped = withStyle(source, styleTarget(segmentsOf(source), 1) as never, 'epigraph');
  expect(wrapped.text).toBe('One.\n\n{{.epigraph\nAll things pass.\n}}\n\nThree.');
  expect(wrapped.text.slice(wrapped.caret)).toMatch(/^All things/);
  const styled = segmentsOf(wrapped.text)[1];
  expect(styled && styleOfBlock(styled)).toBe('epigraph');

  const changed = withStyle(wrapped.text, styled as never, 'notice');
  expect(changed.text).toBe('One.\n\n{{.notice\nAll things pass.\n}}\n\nThree.');

  const plain = withStyle(changed.text, segmentsOf(changed.text)[1] as never, null);
  expect(plain.text).toBe(source);
});

test('a class block that is no style is wrapped again, not taken apart', () => {
  const source = '{{.margin\nAside.\n}}';
  const seg = segmentsOf(source)[0];
  expect(seg && styleOfBlock(seg)).toBeNull();
  expect(withStyle(source, seg as never, 'notice').text).toBe(
    '{{.notice\n{{.margin\nAside.\n}}\n}}',
  );
});

test('with no block, the whole text is styled and its notes stay after it', () => {
  const source = 'One.[^a]\n\nTwo.\n\n[^a]: A note.';
  const target = styleTarget(segmentsOf(source));
  expect(target && withStyle(source, target, 'in-world').text).toBe(
    '{{.in-world\nOne.[^a]\n\nTwo.\n}}\n\n[^a]: A note.',
  );
  expect(styleTarget(segmentsOf(''))).toBeNull();
});

test('six styles, each with a label', () => {
  expect(STYLES.map((s) => s.label)).toEqual([
    'Epigraph',
    'Pull-quote',
    'Notice box',
    'Two columns',
    'Front page',
    'In-world document',
  ]);
});
