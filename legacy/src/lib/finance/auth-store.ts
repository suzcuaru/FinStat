import { create } from 'zustand';
import { apiPost, ApiError } from './api';

/** Роль учётной записи */
export type UserRole = 'admin' | 'user';

/** Пользователь в сессии (из ответов сервера) */
export interface SessionUser {
  id: string;
  name: string;
  role: UserRole;
}

/** Результат действий, которые могут не удаться по причине с сервера */
export interface AuthResult {
  ok: boolean;
  error?: string;
}

export interface AiProviderConfig {
  name: string;
  type: 'built-in' | 'openai-compatible';
  apiUrl?: string;
  apiKey?: string;
  model?: string;
}

/** Ответ getAuth: без сессии — только isFirstLaunch, с сессией — пользователь и настройки */
interface GetAuthResponse {
  isFirstLaunch?: boolean;
  user?: SessionUser | null;
  onboardingCompleted?: boolean;
  aiEnabled?: boolean;
  transactionPeriod?: string;
  aiProviders?: string | null;
  activeAiProvider?: string;
  userName?: string;
}

interface AuthUserResponse {
  user?: SessionUser;
  error?: string;
}

function parseProviders(raw: string | null | undefined): AiProviderConfig[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as AiProviderConfig[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function requestAuthUser(
  path: 'login' | 'register',
  body: Record<string, unknown>
): Promise<AuthResult & { user?: SessionUser }> {
  try {
    const res = await fetch(`/api/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as AuthUserResponse | null;
    if (!res.ok) {
      return { ok: false, error: data?.error || 'Не удалось выполнить вход' };
    }
    if (!data?.user) {
      return { ok: false, error: 'Некорректный ответ сервера' };
    }
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: 'Не удалось подключиться к серверу' };
  }
}

interface AuthState {
  isAuthenticated: boolean;
  user: SessionUser | null;
  isAdmin: boolean;
  isFirstLaunch: boolean;
  onboardingCompleted: boolean;
  aiEnabled: boolean;
  transactionPeriod: string;
  aiProviders: AiProviderConfig[];
  activeAiProvider: string;
  userName: string;
  skipDemoData: boolean;
  isLoading: boolean;
  // Actions
  loadAuth: () => Promise<void>;
  login: (name: string, password: string) => Promise<AuthResult>;
  register: (name: string, password: string) => Promise<AuthResult>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AuthResult>;
  sessionExpired: () => void;
  completeOnboarding: () => Promise<void>;
  setAiEnabled: (enabled: boolean) => Promise<void>;
  setTransactionPeriod: (period: string) => Promise<void>;
  setAiProviders: (providers: AiProviderConfig[], activeProvider: string) => Promise<void>;
  setUserName: (name: string) => Promise<void>;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  isAuthenticated: false,
  user: null,
  isAdmin: false,
  isFirstLaunch: true,
  onboardingCompleted: false,
  aiEnabled: false,
  transactionPeriod: 'this-month',
  aiProviders: [],
  activeAiProvider: '',
  userName: '',
  skipDemoData: false,
  isLoading: true,

  // Состояние входа определяется ответом сервера (сессия в HttpOnly-cookie):
  // если getAuth вернул user — пользователь уже вошёл.
  loadAuth: async () => {
    try {
      const data = await apiPost<GetAuthResponse>('getAuth');
      const user = data.user ?? null;
      if (user) {
        set({
          isAuthenticated: true,
          user,
          isAdmin: user.role === 'admin',
          userName: user.name,
          isFirstLaunch: false,
          onboardingCompleted: data.onboardingCompleted ?? false,
          aiEnabled: data.aiEnabled ?? false,
          transactionPeriod: data.transactionPeriod || 'this-month',
          aiProviders: parseProviders(data.aiProviders),
          activeAiProvider: data.activeAiProvider || '',
          isLoading: false,
        });
      } else {
        set({
          isAuthenticated: false,
          user: null,
          isAdmin: false,
          isFirstLaunch: data.isFirstLaunch ?? get().isFirstLaunch,
          isLoading: false,
        });
      }
    } catch {
      // Сервер недоступен — остаёмся в текущем состоянии, но прекращаем загрузку
      if (!get().isAuthenticated) {
        set({ isLoading: false });
      }
    }
  },

  login: async (name: string, password: string): Promise<AuthResult> => {
    const result = await requestAuthUser('login', { name, password });
    if (!result.ok || !result.user) {
      return { ok: false, error: result.error };
    }
    const user = result.user;
    set({
      isAuthenticated: true,
      user,
      isAdmin: user.role === 'admin',
      userName: user.name,
      isFirstLaunch: false,
    });
    // Дозагрузить настройки сессии (onboarding, AI и т.д.); при сбое вход не сбрасываем
    void get().loadAuth();
    return { ok: true };
  },

  register: async (name: string, password: string): Promise<AuthResult> => {
    const result = await requestAuthUser('register', { name, password });
    if (!result.ok || !result.user) {
      return { ok: false, error: result.error };
    }
    const user = result.user;
    set({
      isAuthenticated: true,
      user,
      isAdmin: user.role === 'admin',
      userName: user.name,
      isFirstLaunch: false,
      // Новая запись начинается с чистыми данными — без автоматических демо-данных
      skipDemoData: true,
    });
    // Дозагрузить настройки сессии; при сбое вход не сбрасываем
    void get().loadAuth();
    return { ok: true };
  },

  logout: async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Локально выходим даже если сервер недоступен
    }
    set({ isAuthenticated: false, user: null, isAdmin: false });
    // Данные предыдущего пользователя не должны оставаться в памяти браузера
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('finflow-session-expired'));
    }
  },

  changePassword: async (currentPassword: string, newPassword: string): Promise<AuthResult> => {
    try {
      await apiPost('changePassword', { currentPassword, newPassword });
      return { ok: true };
    } catch (e) {
      const message = e instanceof ApiError ? e.message : 'Не удалось сменить пароль';
      return { ok: false, error: message };
    }
  },

  // Вызывается помощником api.ts при ответе 401 от /api/data
  sessionExpired: () => {
    if (get().isAuthenticated || get().user) {
      set({ isAuthenticated: false, user: null, isAdmin: false });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('finflow-session-expired'));
      }
    }
  },

  completeOnboarding: async () => {
    set({ onboardingCompleted: true });
    try {
      await apiPost('completeOnboarding');
    } catch {
      // Optimistic update already applied
    }
  },

  setAiEnabled: async (enabled: boolean) => {
    set({ aiEnabled: enabled });
    try {
      await apiPost('setAiEnabled', { enabled });
    } catch {
      // Optimistic update already applied
    }
  },

  setTransactionPeriod: async (period: string) => {
    set({ transactionPeriod: period });
    try {
      await apiPost('setTransactionPeriod', { period });
    } catch {
      // Optimistic update already applied
    }
  },

  setAiProviders: async (providers: AiProviderConfig[], activeProvider: string) => {
    set({ aiProviders: providers, activeAiProvider: activeProvider });
    try {
      await apiPost('setAiProviders', {
        providers: JSON.stringify(providers),
        activeProvider,
      });
    } catch {
      // Optimistic update already applied
    }
  },

  setUserName: async (name: string) => {
    const user = get().user;
    set({
      userName: name,
      ...(user ? { user: { ...user, name } } : {}),
    });
    try {
      await apiPost('setUserName', { name });
    } catch {
      // Optimistic update already applied
    }
  },
}));
