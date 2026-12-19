// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountGate } from '../src/views/AccountGate';

const auth = vi.hoisted(() => ({
  signUp: vi.fn(),
  signIn: vi.fn(),
  resetPassword: vi.fn(),
  lastError: null,
}));
vi.mock('../src/auth/AuthProvider', () => ({
  useAuthStore: () => auth,
  SIGNUP_PENDING_NOTICE: 'If a new account can be created for this email, check your inbox for a confirmation link. If you already have an account, sign in or reset your password.',
}));

beforeAll(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); });
afterAll(() => { vi.unstubAllGlobals(); });

describe('Account form validation', () => {
  let root: Root;
  let el: HTMLDivElement;
  const pick = (formType: string) => el.querySelector<HTMLInputElement>(`input[type="${formType}"]`)!;
  const put = async (field: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const submit = async () => act(async () => {
    el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  const click = async (label: string) => act(async () => {
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click();
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    document.body.appendChild(el = document.createElement('div'));
    root = createRoot(el);
    await act(async () => { root.render(createElement(AccountGate)); });
  });
  afterEach(async () => {
    await act(async () => { root.unmount(); });
    el.remove();
  });

  it('uses the same branded cat on sign-in and signup', async () => {
    const mark = () => el.querySelector<HTMLImageElement>('.gate .emblem img');
    expect(el.querySelector('h1')?.textContent).toBe('Sign in to NekoPocket');
    expect(mark()?.getAttribute('src')).toMatch(/nekopocket-mark\.svg$/);
    expect(mark()?.getAttribute('alt')).toBe('');
    await click('New here? Create an account');
    expect(el.querySelector('h1')?.textContent).toBe('Create an account');
    expect(mark()?.getAttribute('src')).toMatch(/nekopocket-mark\.svg$/);
  });

  it('rejects invalid email for sign-in and reset before calling auth', async () => {
    await put(pick('email'), 'wrong@');
    await put(pick('password'), 'synthetic-password');
    await submit();
    expect(auth.signIn).not.toHaveBeenCalled();
    expect(pick('email').getAttribute('aria-invalid')).toBe('true');
    await click('Forgot password?');
    expect(auth.resetPassword).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Enter a valid email address.');
  });

  it('blocks a short signup password and normalizes surrounding email whitespace', async () => {
    await click('New here? Create an account');
    await put(pick('email'), '  synthetic@example.test  ');
    await put(pick('password'), 'tiny');
    await submit();
    expect(auth.signUp).not.toHaveBeenCalled();
    expect(pick('password').getAttribute('aria-invalid')).toBe('true');
    await put(pick('password'), 'synthetic-password');
    await submit();
    expect(auth.signUp).toHaveBeenCalledWith('synthetic@example.test', 'synthetic-password', 'synthetic');
  });

  it('requires a nonempty login password without applying the signup length to existing accounts', async () => {
    await put(pick('email'), 'synthetic@example.test');
    await submit();
    expect(auth.signIn).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Enter your password.');
    await put(pick('password'), 'old');
    await submit();
    expect(auth.signIn).toHaveBeenCalledWith('synthetic@example.test', 'old');
  });
});
