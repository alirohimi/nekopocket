import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SignOutButton } from '../src/components/SignOutButton';

const render = () =>
  renderToStaticMarkup(createElement(SignOutButton, { onSignOut: () => {} }));

describe('SignOutButton', () => {
  it('renders an unarmed, labelled sign-out button', () => {
    const html = render();
    expect(html).toContain('type="button"');
    expect(html).toContain('class="signoutbtn"');
    expect(html).toContain('aria-label="Sign out"');
    expect(html).toContain('title="Sign out"');
    expect(html).toContain('so-label');
    expect(html).toContain('>Sign out<');
    expect(html).not.toContain('armed');
  });
});
