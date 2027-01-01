export interface InstallEnvironment {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  standalone: boolean;
  displayModeStandalone: boolean;
  hasNativePrompt: boolean;
  hasInstallMethod?: boolean;
}

export type InstallPlatform = 'hidden' | 'ios' | 'native' | 'guide';

export function getInstallPlatform(env: InstallEnvironment): InstallPlatform {
  if (env.standalone || env.displayModeStandalone) return 'hidden';
  if (env.hasNativePrompt || env.hasInstallMethod) return 'native';
  if (/iPhone|iPad|iPod/i.test(env.userAgent) || (env.platform === 'MacIntel' && env.maxTouchPoints > 1)) return 'ios';
  return 'guide';
}
