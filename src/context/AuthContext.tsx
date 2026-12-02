import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  type AuthSession,
  type UserProfile,
} from '../lib/accountApi';
import {
  apiGet,
  apiGetCreditsSummary,
  apiCheckinCredits,
  apiPost,
  clearAdminSession,
  clearApiToken,
  getApiToken,
  setApiToken,
  type CreditSummary,
} from '../utils/api';
import { resolvePhotoUrl } from '../utils/avatar';

interface SessionUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export type AuthSessionPersistence = 'persistent' | 'session';

interface SessionScope {
  generation: number;
  uid: string | null;
}

interface AuthContextType {
  currentUser: SessionUser | null;
  userProfile: UserProfile | null;
  loading: boolean;
  memberType: 0 | 1 | 2;
  isVip: boolean;
  isPro: boolean;
  isAdmin: boolean;
  canAccessAdmin: boolean;
  memberExpire: number | null;
  hasFreeTrial: boolean;
  creditSummary: CreditSummary | null;
  refreshProfile: () => Promise<void>;
  refreshCreditSummary: () => Promise<void>;
  checkinCredits: () => Promise<{
    success: boolean;
    message?: string;
    alreadyCheckedIn?: boolean;
    grantedUnits?: number;
    streakDays?: number;
  }>;
  updateUserProfile: (updates: { displayName?: string; photoURL?: string; password?: string }) => Promise<{ success: boolean; message: string }>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ success: boolean; message: string }>;
  redeemVipCode: (code: string) => Promise<{ success: boolean; message: string; newType?: 1 | 2 }>;
  consumeFreeTrial: () => Promise<boolean>;
  setLocalCustomUser: (session: AuthSession, persistence?: AuthSessionPersistence) => Promise<void>;
  logoutUser: () => Promise<void>;
}

const LOCAL_SESSION_KEY = 'beadgrid_local_session';

function getStorage(persistence: AuthSessionPersistence): Storage | null {
  try {
    if (persistence === 'persistent') {
      return typeof localStorage === 'undefined' ? null : localStorage;
    }
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function isAuthSession(value: unknown): value is AuthSession {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { token?: unknown; profile?: unknown };
  if (typeof candidate.token !== 'string' || !candidate.token || !candidate.profile) return false;
  if (typeof candidate.profile !== 'object') return false;
  return typeof (candidate.profile as { uid?: unknown }).uid === 'string';
}

function readStoredSession(persistence: AuthSessionPersistence): AuthSession | null {
  try {
    const raw = getStorage(persistence)?.getItem(LOCAL_SESSION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isAuthSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function clearStoredSessions(): void {
  for (const persistence of ['persistent', 'session'] as const) {
    try {
      getStorage(persistence)?.removeItem(LOCAL_SESSION_KEY);
    } catch {
      // Storage can be unavailable in private browsing contexts.
    }
  }
}

function writeStoredSession(session: AuthSession, persistence: AuthSessionPersistence): void {
  clearStoredSessions();
  try {
    getStorage(persistence)?.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
  } catch {
    // The in-memory auth state remains usable when Web Storage is blocked.
  }
}

const AuthContext = createContext<AuthContextType>({
  currentUser: null,
  userProfile: null,
  loading: true,
  memberType: 0,
  isVip: false,
  isPro: false,
  isAdmin: false,
  canAccessAdmin: false,
  memberExpire: null,
  hasFreeTrial: false,
  creditSummary: null,
  refreshProfile: async () => undefined,
  refreshCreditSummary: async () => undefined,
  checkinCredits: async () => ({ success: false, message: '' }),
  updateUserProfile: async () => ({ success: false, message: '' }),
  changePassword: async () => ({ success: false, message: '' }),
  redeemVipCode: async () => ({ success: false, message: '' }),
  consumeFreeTrial: async () => false,
  setLocalCustomUser: async () => undefined,
  logoutUser: async () => undefined,
});

export const useAuth = (): AuthContextType => useContext(AuthContext);

export function deriveMembershipState(userProfile: UserProfile | null, now = Date.now()) {
  const memberExpire = userProfile?.member_expire ?? null;
  const active = Boolean(
    userProfile
      && userProfile.isVip
      && (memberExpire === null || memberExpire > now),
  );
  const isAdmin = userProfile?.role === 'admin';
  const memberType: 0 | 1 | 2 = isAdmin ? 2 : active ? userProfile?.member_type ?? 0 : 0;

  return {
    active,
    // Role-based benefits do not change the raw profile or paid-active trial rules.
    memberExpire: isAdmin ? null : memberExpire,
    memberType,
    isVip: isAdmin || memberType >= 1,
    isPro: memberType === 2,
    isAdmin,
  };
}

function sessionUser(profile: UserProfile): SessionUser {
  return {
    uid: profile.uid,
    email: profile.email,
    displayName: profile.displayName,
    photoURL: profile.photoURL,
  };
}

/**
 * 把服务端/本地存储下发 profile 里的头像值统一解析为可直接渲染的 URL。
 * 兼容历史脏数据（落库的 stellabean-api.internal 绝对地址）与后端新约定的
 * 相对路径 `/api/user/avatar/public?id=...`，data:/外部绝对 URL 原样保留。
 */
function withResolvedPhotoURL<T extends { photoURL: string | null }>(profile: T): T {
  return { ...profile, photoURL: resolvePhotoUrl(profile.photoURL) };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [creditSummary, setCreditSummary] = useState<CreditSummary | null>(null);
  const [canAccessAdmin, setCanAccessAdmin] = useState(false);
  const profileRequestRef = useRef(0);
  const sessionPersistenceRef = useRef<AuthSessionPersistence | null>(null);
  const sessionScopeRef = useRef<SessionScope>({ generation: 0, uid: null });

  const isCurrentSession = (scope: SessionScope): boolean => (
    scope.generation === sessionScopeRef.current.generation && scope.uid === sessionScopeRef.current.uid
  );

  const advanceSession = (uid: string | null): SessionScope => {
    const scope = { generation: sessionScopeRef.current.generation + 1, uid };
    sessionScopeRef.current = scope;
    return scope;
  };

  const applySession = (session: AuthSession, persistence: AuthSessionPersistence, fresh = true): SessionScope => {
    if (fresh) clearAdminSession();
    setApiToken(session.token, persistence === 'persistent');
    const profile = withResolvedPhotoURL(session.profile);
    const scope = advanceSession(profile.uid);
    sessionPersistenceRef.current = persistence;
    setCurrentUser(sessionUser(profile));
    setUserProfile(profile);
    // Stored profiles are not evidence of a current server-side grant.
    setCanAccessAdmin(fresh && profile.canAccessAdmin === true && profile.authProvider !== 'guest');
    setCreditSummary(null);
    writeStoredSession(session, persistence);
    return scope;
  };

  const clearSession = (): void => {
    clearApiToken();
    clearAdminSession();
    clearStoredSessions();
    advanceSession(null);
    sessionPersistenceRef.current = null;
    setCurrentUser(null);
    setUserProfile(null);
    setCanAccessAdmin(false);
    setCreditSummary(null);
    setLoading(false);
  };

  const applyProfile = (profile: UserProfile, scope: SessionScope, requestId: number): boolean => {
    if (!isCurrentSession(scope) || !scope.uid || profile.uid !== scope.uid) return false;
    const resolved = withResolvedPhotoURL(profile);
    setUserProfile(resolved);
    if (requestId === profileRequestRef.current) {
      setCanAccessAdmin(resolved.canAccessAdmin === true && resolved.authProvider !== 'guest');
    }
    setCurrentUser(sessionUser(resolved));
    const persistence = sessionPersistenceRef.current;
    if (persistence) {
      const saved = readStoredSession(persistence);
      if (saved?.profile.uid === scope.uid) writeStoredSession({ ...saved, profile: resolved }, persistence);
    }
    return true;
  };

  useEffect(() => {
    const handleUnauthorized = () => clearSession();

    if (typeof window !== 'undefined') {
      window.addEventListener('unauthorized', handleUnauthorized);
    }
    return () => {
      window.removeEventListener('unauthorized', handleUnauthorized);
      // Invalidate outstanding work without clearing a session another Provider may restore.
      advanceSession(null);
    };
  }, []);

  useEffect(() => {
    const restoreSession = async (): Promise<void> => {
      let scope = sessionScopeRef.current;
      try {
        const persistentSession = readStoredSession('persistent');
        const sessionSession = readStoredSession('session');
        const saved = persistentSession
          ? { session: persistentSession, persistence: 'persistent' as const }
          : sessionSession
          ? { session: sessionSession, persistence: 'session' as const }
          : null;
        if (saved) {
          scope = applySession(saved.session, saved.persistence, false);
          await refreshProfileFromServer(scope, saved.session.profile);
          // Keep session restoration responsive when an older Worker has not
          // deployed the credits endpoint yet.
          if (isCurrentSession(scope)) void refreshCreditSummaryFromServer(scope);
        }
      } catch (error) {
        if (!isCurrentSession(scope)) return;
        console.error('Authentication initialization failed:', error);
        clearSession();
      } finally {
        if (isCurrentSession(scope)) setLoading(false);
      }
    };
    void restoreSession();
  }, []);

  const refreshProfileFromServer = async (scope: SessionScope, fallback?: UserProfile): Promise<void> => {
    if (!scope.uid || !isCurrentSession(scope)) return;
    const requestId = ++profileRequestRef.current;
    setCanAccessAdmin(false);
    const result = await apiGet<UserProfile>('/api/user-profile');
    if (!isCurrentSession(scope) || requestId !== profileRequestRef.current) return;
    if (!result.ok || !result.data) {
      if (!fallback) throw new Error(result.error ?? '用户资料加载失败');
      return;
    }
    applyProfile(result.data, scope, requestId);
  };

  const refreshProfile = async (): Promise<void> => {
    const scope = sessionScopeRef.current;
    if (currentUser?.uid === scope.uid) await refreshProfileFromServer(scope);
  };

  const refreshCreditSummaryFromServer = async (scope: SessionScope): Promise<void> => {
    if (!scope.uid || !isCurrentSession(scope)) return;
    if (!getApiToken()) {
      setCreditSummary(null);
      return;
    }
    const result = await apiGetCreditsSummary();
    if (!isCurrentSession(scope)) return;
    if (!result.ok || !result.data) {
      // apiRequest already handles 401 by clearing the auth token and emitting
      // the shared unauthorized event. Keep the last successful summary for
      // transient failures so the account panel does not flicker.
      if (result.status === 401) setCreditSummary(null);
      return;
    }
    setCreditSummary(result.data);
  };

  const refreshCreditSummary = async (): Promise<void> => {
    const scope = sessionScopeRef.current;
    if (currentUser?.uid === scope.uid) await refreshCreditSummaryFromServer(scope);
  };

  const checkinCredits = async (): Promise<{
    success: boolean;
    message?: string;
    alreadyCheckedIn?: boolean;
    grantedUnits?: number;
    streakDays?: number;
  }> => {
    const scope = sessionScopeRef.current;
    if (!currentUser || currentUser.uid !== scope.uid) return { success: false, message: '请先登录账号' };
    try {
      const response = await apiCheckinCredits();
      if (!isCurrentSession(scope)) return { success: false, message: '登录状态已变化，请重试' };
      if (!response.ok) {
        if (response.status === 401) return { success: false, message: '请先登录账号' };
        return { success: false, message: response.error ?? '签到失败，请稍后重试' };
      }
      // 2026-11-26 修复首签必失败：worker 对当日首次签到返回 201 Created，
      // 信封 success=true 即服务端已受理；响应 data 里没有内层 success 字段
      // （字段名是 alreadyClaimed/streakDay，与旧判定的 alreadyCheckedIn/
      // streakDays 也不一致），旧逻辑 payload.success===true 把首签全部误报
      // 为「签到失败」。现在信封 ok 即成功，重复签到以 alreadyClaimed 识别。
      const payload = (response.data ?? {}) as unknown as Record<string, unknown>;
      const alreadyCheckedIn = payload.alreadyClaimed === true || payload.alreadyCheckedIn === true;
      const result = {
        success: !alreadyCheckedIn,
        message: typeof payload.message === 'string' ? payload.message : undefined,
        alreadyCheckedIn,
        grantedUnits: typeof payload.grantedUnits === 'number' ? payload.grantedUnits : undefined,
        streakDays: typeof payload.streakDay === 'number'
          ? payload.streakDay
          : typeof payload.streakDays === 'number' ? payload.streakDays : undefined,
      };
      if (result.success || result.alreadyCheckedIn) {
        await refreshCreditSummaryFromServer(scope);
      }
      return result;
    } catch (error) {
      console.error('Credit check-in failed:', error);
      return { success: false, message: '签到失败，请检查网络后重试' };
    }
  };

  const setLocalCustomUser = async (
    session: AuthSession,
    persistence: AuthSessionPersistence = 'persistent',
  ): Promise<void> => {
    const scope = applySession(session, persistence);
    setLoading(false);
    void refreshCreditSummaryFromServer(scope);
  };

  const logoutUser = async (): Promise<void> => {
    clearSession();
  };

  const consumeFreeTrial = async (): Promise<boolean> => {
    const scope = sessionScopeRef.current;
    if (!currentUser || currentUser.uid !== scope.uid || userProfile?.freeTrialUsed) return false;
    const result = await apiPost<{ consumed: boolean }>('/api/auth/consume-free-trial');
    if (!isCurrentSession(scope) || !result.ok) return false;
    await refreshProfileFromServer(scope);
    return isCurrentSession(scope);
  };

  const redeemVipCode = async (code: string): Promise<{ success: boolean; message: string; newType?: 1 | 2 }> => {
    const scope = sessionScopeRef.current;
    if (!currentUser || currentUser.uid !== scope.uid) return { success: false, message: '请先登录账号' };
    const requestId = ++profileRequestRef.current;
    const result = await apiPost<{ profile: UserProfile }>('/api/redeem-code', {
      code: code.trim().toUpperCase(),
    });
    if (!isCurrentSession(scope)) return { success: false, message: '登录状态已变化，请重新兑换' };
    if (!result.ok || !result.data) return { success: false, message: result.error ?? '兑换失败' };
    if (!applyProfile(result.data.profile, scope, requestId)) return { success: false, message: '登录状态已变化，请重新兑换' };
    return {
      success: true,
      message: '兑换成功',
      newType: result.data.profile.member_type === 0 ? undefined : result.data.profile.member_type,
    };
  };

  const updateUserProfile = async (updates: { displayName?: string; photoURL?: string; password?: string }): Promise<{ success: boolean; message: string }> => {
    const scope = sessionScopeRef.current;
    if (!userProfile || userProfile.uid !== scope.uid) return { success: false, message: '尚未登录账号' };
    const requestId = ++profileRequestRef.current;
    const result = await apiPost<UserProfile>('/api/user-profile/update', updates);
    if (!isCurrentSession(scope)) return { success: false, message: '登录状态已变化，请重新保存' };
    if (!result.ok || !result.data) {
      return { success: false, message: result.error ?? '个人资料保存失败，请稍后重试' };
    }
    if (!applyProfile(result.data, scope, requestId)) return { success: false, message: '登录状态已变化，请重新保存' };
    return { success: true, message: '个人资料修改成功！' };
  };

  /**
   * 修改登录密码。服务端会递增会话版本使所有旧 JWT 失效，并随响应下发
   * 新 token；这里用新 token 更新本地存储，当前设备保持登录，其他设备
   * 自动退出。
   */
  const changePassword = async (currentPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> => {
    const scope = sessionScopeRef.current;
    if (!userProfile || userProfile.uid !== scope.uid) return { success: false, message: '尚未登录账号' };
    const result = await apiPost<{ profile: UserProfile; token?: string }>('/api/user/change-password', {
      currentPassword,
      newPassword,
    });
    if (!isCurrentSession(scope)) return { success: false, message: '登录状态已变化，请重新操作' };
    if (!result.ok || !result.data) {
      return { success: false, message: result.error ?? '密码修改失败，请稍后重试' };
    }
    const persistence = sessionPersistenceRef.current;
    if (result.data.token && persistence) {
      setApiToken(result.data.token, persistence === 'persistent');
      const saved = readStoredSession(persistence);
      if (saved?.profile.uid === scope.uid) {
        writeStoredSession({ ...saved, token: result.data.token, profile: result.data.profile }, persistence);
      }
    }
    const requestId = ++profileRequestRef.current;
    applyProfile(result.data.profile, scope, requestId);
    return { success: true, message: '密码修改成功，其他设备已自动退出' };
  };

  const { active, memberExpire, memberType, isVip, isPro, isAdmin } = deriveMembershipState(userProfile);

  return (
    <AuthContext.Provider value={{
      currentUser,
      userProfile,
      loading,
      memberType,
      isVip,
      isPro,
      isAdmin,
      canAccessAdmin,
      memberExpire,
      hasFreeTrial: Boolean(currentUser && !active && !userProfile?.freeTrialUsed),
      creditSummary,
      refreshProfile,
      refreshCreditSummary,
      checkinCredits,
      updateUserProfile,
      changePassword,
      redeemVipCode,
      consumeFreeTrial,
      setLocalCustomUser,
      logoutUser,
    }}>
      {children}
    </AuthContext.Provider>
  );
};
