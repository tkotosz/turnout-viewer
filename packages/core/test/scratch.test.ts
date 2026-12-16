import { describe, expect, it } from 'vitest';
import { isResultHeight, resultPage } from '../src/index.ts';

describe('the page a result is shown in', () => {
  const dump = '<pre class=sf-dump id=sf-dump-1>"ada"</pre><script>Sfdump("sf-dump-1")</script>';
  const page = resultPage(dump);

  it('holds the HTML as it is given', () => {
    expect(page).toContain(`<body>\n${dump}\n<script>`);
  });

  it('lets nothing load but its inline style and scripts', () => {
    expect(page).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">`,
    );
    // the policy comes before anything the result holds
    expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf(dump));
  });

  it('tells the viewer its height', () => {
    expect(page).toContain('parent.postMessage({ scratchHeight:');
  });
});

describe("what the result's frame says", () => {
  it('is its height, a number', () => {
    expect(isResultHeight({ scratchHeight: 120 })).toBe(true);
    expect(isResultHeight({ scratchHeight: '120' })).toBe(false);
    expect(isResultHeight({ scratchHeight: Infinity })).toBe(false);
    expect(isResultHeight({ height: 120 })).toBe(false);
    expect(isResultHeight(null)).toBe(false);
    expect(isResultHeight(120)).toBe(false);
  });
});
