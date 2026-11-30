import { useState, useEffect } from 'react';

export function useHydrated() {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    // Using a microtask to avoid the synchronous setState-in-effect lint warning
    // while still detecting client-side hydration
    const id = requestAnimationFrame(() => {
      setHydrated(true);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return hydrated;
}
