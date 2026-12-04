const PREFIX = 'pokemon-redeem-helper:';

export interface Store {
  read<T>(key: string, fallback: T): T;
  write(key: string, value: unknown): void;
}

// Storage access throws in some private browsing setups. The helper keeps working without it.
function createStore(getStorage: () => Storage): Store {
  return {
    read(key, fallback) {
      try {
        const raw = getStorage().getItem(PREFIX + key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    write(key, value) {
      try {
        getStorage().setItem(PREFIX + key, JSON.stringify(value));
      } catch {
        return;
      }
    },
  };
}

export const deviceStore = createStore(() => window.localStorage);
export const sessionStore = createStore(() => window.sessionStorage);
