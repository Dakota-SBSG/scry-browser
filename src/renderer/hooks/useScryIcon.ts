import scryIconDark from '../assets/scry-icon.png';
import scryIconLight from '../assets/scry-icon-light.png';
import { useBrowserStore } from '../store/useBrowserStore';

/**
 * Returns the white-on-black SCRY icon in dark mode and the black-on-white
 * SCRY icon in light mode (resolving 'system' against nativeTheme).
 */
export function useScryIcon(): string {
  const theme = useBrowserStore((s) => s.settings.theme);
  const nativeTheme = useBrowserStore((s) => s.windowMeta.nativeTheme);
  const isDark = theme === 'dark' || (theme === 'system' && nativeTheme === 'dark');
  return isDark ? scryIconDark : scryIconLight;
}
