// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecoveryGate } from '../src/views/RecoveryGate';

const state = vi.hoisted(() => ({
  reset: vi.fn(),
  signOut: vi.fn(),
  unlock: vi.fn(),
  recover: vi.fn(),
  archive: vi.fn(),
  managed:false,
  erase: vi.fn(),
  create: vi.fn(),
}));
vi.mock('../src/auth/AuthProvider', () => ({
  useAuthStore: () => ({ resetAccountPassword: state.reset, signOut: state.signOut }),
}));
vi.mock('../src/store/store', () => ({
  useVaultStore: () => ({ managedRecovery:state.managed, unlock: state.unlock, unlockWithAccountPassword: state.unlock, recoverVault: state.recover, archiveLockedVault: state.archive, eraseAll: state.erase, createVault: state.create }),
}));

beforeAll(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); });
afterAll(() => { vi.unstubAllGlobals(); });

describe('Password recovery preserves the existing vault', () => {
  let root: Root;
  let panel: HTMLDivElement;

  const button = (label: string) => [...panel.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
  const click = async (e: HTMLElement) => act(async () => { e.click(); });
  const submit = async () => act(async () => {
    panel.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  const fill = async (el: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    state.managed=false;
    state.unlock.mockResolvedValue('locked');
    state.recover.mockResolvedValue('unlocked');
    panel = document.createElement('div');
    document.body.appendChild(panel);
    root = createRoot(panel);
    await act(async () => { root.render(createElement(RecoveryGate, { onDone: vi.fn() })); });
  });
  afterEach(async () => {
    await act(async () => { root.unmount(); });
    panel.remove();
  });

  it('warns before changing the password and rejects submission without acknowledgment', async () => {
    expect(panel.textContent).toMatch(/new password usually cannot unlock your old vault/i);
    const inputs = panel.querySelectorAll<HTMLInputElement>('input[type=password]');
    await fill(inputs[0], 'synthetic-new-password');
    await fill(inputs[1], 'synthetic-new-password');
    expect(button('Set password').disabled).toBe(true);
    await submit();
    expect(state.reset).not.toHaveBeenCalled();
    expect(state.erase).not.toHaveBeenCalled();
  });

  it('can cancel the reset without a password change or erasure', async () => {
    await click(button('Cancel reset and sign out'));
    expect(state.signOut).toHaveBeenCalledWith('local');
    expect(state.reset).not.toHaveBeenCalled();
    expect(state.create).not.toHaveBeenCalled();
    expect(state.erase).not.toHaveBeenCalled();
  });

  it('after acknowledging, can leave a locked vault intact', async () => {
    const inputs = panel.querySelectorAll<HTMLInputElement>('input[type=password]');
    await fill(inputs[0], 'synthetic-new-password');
    await fill(inputs[1], 'synthetic-new-password');
    const ack = panel.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    await click(ack);
    await submit();
    expect(state.reset).toHaveBeenCalledOnce();
    expect(state.reset).toHaveBeenCalledWith('synthetic-new-password');
    expect(panel.textContent).toContain("Old data can't be opened");
    await click(button('Keep my data and sign out'));
    expect(state.signOut).toHaveBeenCalledWith('local');
    expect(state.create).not.toHaveBeenCalled();
    expect(state.erase).not.toHaveBeenCalled();
  });
  it('reconnects a previously reset account with the old key only once', async () => {
    const inputs = panel.querySelectorAll<HTMLInputElement>('input[type=password]');
    await fill(inputs[0], 'synthetic-new-password');
    await fill(inputs[1], 'synthetic-new-password');
    await click(panel.querySelector<HTMLInputElement>('input[type=checkbox]')!);
    await submit();
    const previous = panel.querySelector<HTMLInputElement>('input[type=password]')!;
    await fill(previous, 'synthetic-previous-password');
    await submit();
    expect(state.recover).toHaveBeenCalledWith('synthetic-previous-password', 'synthetic-new-password');
    expect(state.reset).toHaveBeenCalledTimes(1);
    expect(state.erase).not.toHaveBeenCalled();
  });

  it('lets a user who does not remember their old password continue only after explicit archive confirmation', async () => {
    state.archive.mockResolvedValue('unlocked');
    const inputs = panel.querySelectorAll<HTMLInputElement>('input[type=password]');
    await fill(inputs[0], 'synthetic-new-password');
    await fill(inputs[1], 'synthetic-new-password');
    await click(panel.querySelector<HTMLInputElement>('input[type=checkbox]')!);
    await submit();
    await click(button('I forgot my previous password'));
    expect(panel.textContent).toMatch(/old data will remain encrypted/i);
    expect(button('Archive old data and continue').disabled).toBe(true);
    expect(state.archive).not.toHaveBeenCalled();
    const ack=panel.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    await click(ack);
    await click(button('Archive old data and continue'));
    expect(state.archive).toHaveBeenCalledWith('synthetic-new-password');
    expect(state.erase).not.toHaveBeenCalled();
    expect(state.create).not.toHaveBeenCalled();
  });

  it('managed recovery resets with no previous-password or additional consent prompt',async()=>{
    state.managed=true;state.unlock.mockResolvedValue('unlocked');
    await act(async()=>root.render(createElement(RecoveryGate,{onDone:vi.fn()})));
    expect(panel.textContent).toMatch(/Automatic recovery is enabled/);
    expect(panel.querySelector('input[type=checkbox]')).toBeNull();
    const inputs=panel.querySelectorAll<HTMLInputElement>('input[type=password]');
    await fill(inputs[0],'new-login-password');await fill(inputs[1],'new-login-password');
    expect(button('Set password').disabled).toBe(false);
    await submit();
    expect(state.reset).toHaveBeenCalledWith('new-login-password');
    expect(state.unlock).toHaveBeenCalledWith('new-login-password');
    expect(state.recover).not.toHaveBeenCalled();
    expect(state.archive).not.toHaveBeenCalled();
  });

});
