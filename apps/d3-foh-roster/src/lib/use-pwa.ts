/**
 * True when the app is running installed (home screen / standalone), so install UI can hide itself.
 * Reads in an effect: on the server there is no matchMedia and the user agent is not the reader's.
 */
import { useEffect, useState } from 'react';

export function useIsPwaMode() {
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)');
    const fullscreen = window.matchMedia('(display-mode: fullscreen)');
    const update = () => {
      const ios = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      setInstalled(standalone.matches || fullscreen.matches || ios);
    };
    update();
    standalone.addEventListener('change', update);
    fullscreen.addEventListener('change', update);
    return () => {
      standalone.removeEventListener('change', update);
      fullscreen.removeEventListener('change', update);
    };
  }, []);
  return installed;
}
