import { loadTodoWorkspace, todoRequest, mapTodoTask, type TodoWorkspace } from './lib/todoWorkspace';
import LaunchScreen from './components/LaunchScreen';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { TaskItem, AppUser } from './types';
import { toLocalDateStr, todayStr, updateThemeIcon } from './utils';
import { supabase } from './lib/supabase';
import { fetchOdooSessionName } from './hooks/useOdooSessionName';
import { LandingPage } from './pages/LandingPage';
import { Home } from './pages/Home';
import { api, checkSession } from './lib/api';
import CatMascot from './components/CatMascot.jsx';
import MolarAIFloat from './components/MolarAIFloat.jsx';
import type { TaskDataStatus } from './aiExperience/dataChat/contracts/groundedDataResult';
import { PersonalizedInsightBridgeProvider } from './aiExperience/petDialogue/PersonalizedInsightBridge';
import TodoVirtualPet from './petExperience/TodoVirtualPet';
import MeowdokuLauncher from './petExperience/MeowdokuLauncher';
import {
  normalizeTheme,
  readStoredTheme,
  readThemeCookie,
  writeThemeCookie,
  writeStoredTheme,
  applyThemeToDocument,
  resolveTheme,
  broadcastTheme,
  syncThemeFromOdoo,
  pushThemeToOdoo,
  THEME_SYNC,
  type ThemePreference,
} from './lib/themeSync';

const SEED_DATA: TaskItem[] = [
];

const DEFAULT_USER: AppUser = {
  user_id: '123e4567-e89b-12d3-a456-426614174000',
  name: 'Alex Carter',
  email: 'alex@todomanager.com',
  account_type: 'individual',
  phone: '+1 234 567 890',
  position: 'Product Designer',
  company_name: 'MrBur Studio',
  avatar_url: null,
  background_url: null,
  status: 'active',
  plan: 'pro',
  show_completed: true,
};

export default function App() {
  // Snabbb theme inheritance: Worker-injected value/cookie first, mini-app fallback second.
  const [theme, setTheme] = useState<ThemePreference>(() => readStoredTheme() || 'light');

  useEffect(() => {
    const normalized = normalizeTheme(theme) || 'light';
    applyThemeToDocument(normalized);
    updateThemeIcon(resolveTheme(normalized));
  }, [theme]);

  useEffect(() => {
    syncThemeFromOdoo((odooTheme) => {
      setTheme((current) => (current === odooTheme ? current : odooTheme));
    });
  }, []);

  useEffect(() => {
    const handleStorageSync = (event: StorageEvent) => {
      if (event.key !== THEME_SYNC.localStorageKey && event.key !== 'snabbb-theme') return;
      const next = normalizeTheme(event.newValue);
      if (next) setTheme((current) => (current === next ? current : next));
    };

    const handleMessageSync = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.type !== THEME_SYNC.messageType) return;
      if (data.source === THEME_SYNC.appSource) return;

      const next = normalizeTheme(data.theme);
      if (next) setTheme((current) => (current === next ? current : next));
    };

    const handleSystemThemeChange = () => {
      setTheme((current) => {
        if (current === 'system') applyThemeToDocument('system');
        return current;
      });
    };

    let lastCookie = readThemeCookie();
    const cookieInterval = window.setInterval(() => {
      const currentCookie = readThemeCookie();
      if (currentCookie && currentCookie !== lastCookie) {
        lastCookie = currentCookie;
        setTheme((current) => (current === currentCookie ? current : currentCookie));
      }
    }, 1000);

    const mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)');

    window.addEventListener('storage', handleStorageSync);
    window.addEventListener('message', handleMessageSync);
    mediaQuery?.addEventListener?.('change', handleSystemThemeChange);
    mediaQuery?.addListener?.(handleSystemThemeChange);

    return () => {
      window.removeEventListener('storage', handleStorageSync);
      window.removeEventListener('message', handleMessageSync);
      mediaQuery?.removeEventListener?.('change', handleSystemThemeChange);
      mediaQuery?.removeListener?.(handleSystemThemeChange);
      window.clearInterval(cookieInterval);
    };
  }, []);

  const handleSetTheme = (newTheme: ThemePreference) => {
    const normalized = normalizeTheme(newTheme) || 'light';
    setTheme(normalized);
    writeThemeCookie(normalized);
    writeStoredTheme(normalized);
    broadcastTheme(normalized);
    void pushThemeToOdoo(normalized);
  };
  // State
  const [tasks, setTasks] = useState<TaskItem[]>(SEED_DATA);
  const [user, setUser] = useState<AppUser>(DEFAULT_USER);

  const [session, setSession] = useState<any>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [isVirtualPetOpen, setIsVirtualPetOpen] = useState(false);
  const [isAuthFormActive, setIsAuthFormActive] = useState(false);
  const [isMeowdokuOpen, setIsMeowdokuOpen] = useState(false);

  // Phase-3 Data-Driven Chat readiness gate. Instruments the EXISTING
  // task-loading flow only — no new Supabase query. Distinguishes
  // "still loading" / "successfully loaded (including zero tasks)" /
  // "fetch failed", which `tasks` alone cannot (it starts as `[]` and
  // stays whatever it was on a failed fetch). See
  // aiExperience/dataChat/contracts/groundedDataResult.ts's
  // `TaskDataStatus` doc comment.
  const [workspace, setWorkspace] = useState<TodoWorkspace | null>(null);
  const [workspaceError, setWorkspaceError] = useState('');
  const [taskDataStatus, setTaskDataStatus] = useState<TaskDataStatus>('loading');

  const aiContext = useMemo(() => {
    const pendingTasks = tasks.filter(task => !task.done);
    const completedTasks = tasks.filter(task => task.done);
    const overdueTasks = pendingTasks.filter(task => task.date && task.date < todayStr());
    const todayTasks = pendingTasks.filter(task => task.date === todayStr());
    const upcomingTasks = pendingTasks
      .filter(task => task.date && task.date > todayStr())
      .sort((a, b) => `${a.date || ''} ${a.time || ''}`.localeCompare(`${b.date || ''} ${b.time || ''}`))
      .slice(0, 8);

    return [
      `Module: To-Do Manager`,
      `User: ${user.name}`,
      `Email: ${user.email}`,
      `Total items: ${tasks.length}`,
      `Pending items: ${pendingTasks.length}`,
      `Completed items: ${completedTasks.length}`,
      `Due today: ${todayTasks.length}`,
      `Overdue: ${overdueTasks.length}`,
      `Upcoming items: ${upcomingTasks.map(task => `${task.title} (${task.date}${task.time ? ` ${task.time}` : ''})`).join('; ') || 'None'}`,
    ].join('\n');
  }, [tasks, user]);

  // Persistence removed (no localStorage)

  // Auth Sync
  useEffect(() => {
    const client = supabase;
    if (!client) {
      setIsAuthChecking(false);
      return;
    }

    let isMounted = true;
    let initialCheckDone = false;
    let resolvedUserId: string | null = null;
    let syncVersion = 0;

    const syncUserAndDataFromDatabase = async () => {
      const version = ++syncVersion;
      const isCurrent = () => isMounted && version === syncVersion;
      // Phase-3 readiness reset — a re-sync (auth change, retry) must not
      // leave a stale previous 'ready'/'error' status visible while a new
      // fetch is in flight. See TaskDataStatus's doc comment.
      if (isCurrent()) {
        setTaskDataStatus('loading');
        setTasks([]);
        setWorkspace(null);
        setWorkspaceError('');
        setIsAuthChecking(true);
      }

      try {
        // Use the SSO exchange from api.ts
        const session = await checkSession(!initialCheckDone);
        initialCheckDone = true;

        if (!session) {
          if (isCurrent()) {
            resolvedUserId = null;
            setSession(null);
            setUser(DEFAULT_USER);
            setTasks(SEED_DATA);
            // No session means "no tasks" is a real, deterministically
            // resolved state (not an in-flight fetch) — genuinely ready,
            // known-empty.
            setTaskDataStatus('ready');
            setIsAuthChecking(false);
          }
          return;
        }

        // A session alone is not enough to choose an account-specific UI.
        // Keep the auth gate closed until this identity's profile has been
        // resolved, so no previous/default dashboard can flash meanwhile.
        if (isCurrent()) {
          resolvedUserId = session.user.id;
          setSession(session);
        }

        const authUser = session.user;
        const fallbackName =
          authUser.user_metadata?.name ||
          authUser.user_metadata?.full_name ||
          authUser.email?.split('@')[0] ||
          DEFAULT_USER.name;

        let nextUser: AppUser = {
          ...DEFAULT_USER,
          user_id: authUser.id,
          email: authUser.email || DEFAULT_USER.email,
          name: fallbackName,
        };

        const { data: profile } = await client
          .from('profiles')
          .select('name,email,phone,position,company_name,account_type,avatar_url,background_url,status,plan,default_list_id,task_theme,accent,show_completed')
          .eq('user_id', authUser.id)
          .maybeSingle();

        if (profile) {
          nextUser = {
            ...nextUser,
            name: profile.name || nextUser.name,
            email: profile.email || nextUser.email,
            phone: profile.phone || nextUser.phone,
            position: profile.position || nextUser.position,
            company_name: profile.company_name || nextUser.company_name,
            account_type: profile.account_type || nextUser.account_type,
            avatar_url: profile.avatar_url ?? nextUser.avatar_url,
            background_url: profile.background_url ?? nextUser.background_url,
            status: profile.status || nextUser.status,
            plan: profile.plan || nextUser.plan,
            default_list_id: profile.default_list_id || nextUser.default_list_id,
            task_theme: profile.task_theme || nextUser.task_theme,
            accent: profile.accent || nextUser.accent,
            show_completed: profile.show_completed ?? nextUser.show_completed,
          };
        }

        if (isCurrent()) {
          setUser(nextUser);
          setIsAuthChecking(false);
          // Name from Odoo get_session_info (same source as the App Gallery).
          void fetchOdooSessionName(nextUser.email).then((odooName) => {
            if (!odooName || !isCurrent()) return;
            setUser((current) => (current.user_id === nextUser.user_id ? { ...current, name: odooName } : current));
          });
        }

        const selectedWorkspace = await loadTodoWorkspace(authUser.id);
        const taskResult = await todoRequest('/tasks', 'GET', undefined, selectedWorkspace);
        if (!Array.isArray(taskResult.tasks)) throw new Error('Unable to load workspace tasks.');
        if (isCurrent()) {
          setWorkspace(selectedWorkspace);
          setTasks(taskResult.tasks.map(mapTodoTask));
          setTaskDataStatus('ready');
        }

      } catch (err) {
        console.error('[auth] Error in syncUserAndDataFromDatabase:', err);
        if (isCurrent()) {
          setTaskDataStatus('error');
          setWorkspaceError(err instanceof Error ? err.message : 'Unable to load workspace.');
          setIsAuthChecking(false);
        }
      }
    };

    syncUserAndDataFromDatabase();

    const { data: authListener } = client.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;

      // Supabase can emit an initial null auth event while the explicit SSO
      // token exchange is still in flight. Do not expose the landing page
      // during that short race; the initial check below owns the UI state.
      if (!initialCheckDone) return;

      const nextUserId = session?.user?.id ?? null;

      // Returning to a backgrounded tab resumes Supabase token refresh and
      // can emit TOKEN_REFRESHED or a repeated SIGNED_IN event for the same
      // account. That is credential maintenance, not a workspace change.
      // Updating only the session preserves the active Todo view, unsaved
      // input and the currently open shared pet/game screen.
      if (
        nextUserId !== null &&
        nextUserId === resolvedUserId &&
        (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN')
      ) {
        setSession(session);
        return;
      }

      setSession(session);
      if (!session) {
        ++syncVersion;
        setTasks([]);
        setWorkspace(null);
        resolvedUserId = null;
        setUser(DEFAULT_USER);
        setIsAuthChecking(false);
        // Clear previous account data and invalidate in-flight reads.
        setTaskDataStatus('loading');
        return;
      }
      // A different authenticated identity may arrive without an
      // intermediate null session. Clear the previous user's presentation
      // and close the gate before resolving the new profile.
      setUser(DEFAULT_USER);
      resolvedUserId = nextUserId;
      setIsAuthChecking(true);
      syncUserAndDataFromDatabase();
    });

    // A tab open before someone logs out of Snabbb elsewhere never finds out
    // on its own: checkSession's local-session shortcut (see lib/api.ts)
    // means it only ever makes a real network call once, on the very first
    // check above -- after that it just trusts localStorage forever. Forcing
    // a real check whenever this tab regains focus closes that gap. No need
    // to touch React state here directly: a 401 makes checkSession() call
    // supabase.auth.signOut() internally, and the onAuthStateChange listener
    // just above already reacts to that the same way it reacts to any other
    // local sign-out.
    const revalidateOnFocus = () => {
      if (document.visibilityState === 'visible') {
        checkSession(true).catch((err) => {
          console.error('[auth] revalidateOnFocus failed:', err);
        });
      }
    };
    document.addEventListener('visibilitychange', revalidateOnFocus);
    window.addEventListener('focus', revalidateOnFocus);

    return () => {
      isMounted = false;
      authListener.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', revalidateOnFocus);
      window.removeEventListener('focus', revalidateOnFocus);
    };
  }, []);

  const handleLogout = async () => {
    // 1. Annihilate all shared cookies across main site and current site immediately
    const host = window.location.hostname.replace(/^www\./, '');
    const isLocal = host === 'localhost' || host === '127.0.0.1';

    const cookiesToClear = ['session_id', 'mrbur_sso'];
    cookiesToClear.forEach(cookie => {
      document.cookie = `${cookie}=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;`;
      if (!isLocal && host) {
        document.cookie = `${cookie}=; path=/; domain=.${host}; expires=Thu, 01 Jan 1970 00:00:01 GMT;`;
        document.cookie = `${cookie}=; path=/; domain=${host}; expires=Thu, 01 Jan 1970 00:00:01 GMT;`;
        const domainParts = host.split('.');
        if (domainParts.length > 2) {
          const rootDomain = domainParts.slice(-2).join('.');
          document.cookie = `${cookie}=; path=/; domain=.${rootDomain}; expires=Thu, 01 Jan 1970 00:00:01 GMT;`;
        }
      }
    });

    try {
      // 2. Send logout request to backend just in case we need to clear HTTP-only sessions
      await api.post('/logout').catch(() => { });
    } catch (err) {
      console.warn('[auth] Error logging out from backend:', err);
    }

    // 3. Clear local Supabase session
    if (supabase) {
      // Supabase signOut might throw a 400 Invalid Refresh Token error if the session is already revoked.
      // This is normal and harmless, as it still clears local storage tokens.
      await supabase.auth.signOut().catch(() => { });
    }

    setSession(null);
    setUser(DEFAULT_USER);
    setTasks(SEED_DATA);
    // Explicit logout deterministically resolves to "no tasks" — genuinely
    // ready, known-empty, matching the no-session path in
    // syncUserAndDataFromDatabase.
    setTaskDataStatus('ready');
  };

  // The auth gate drops as soon as the profile is resolved, but the workspace and tasks
  // are fetched right after that. Keep the launch screen up until they are ready (or
  // failed), so the page never shows its own "Loading workspace…" placeholder.
  if (isAuthChecking || (session && taskDataStatus === 'loading')) {
    // Same screen as the gallery's /opening.html and index.html's splash.
    return <LaunchScreen status={session ? 'Loading your tasks…' : 'Signing you in…'} />;
  }

  if (!session) {
    return (
      <>
        <LandingPage
          onStart={() => { }}
          onAuthFormActiveChange={setIsAuthFormActive}
        />
        <div className={isAuthFormActive ? 'hidden' : 'contents'}>
          <CatMascot disabled />
          <MolarAIFloat disabled />
        </div>
      </>
    );
  }

  return (
    // Home (Phase-2's own consumer/publisher) and CatMascot (the proactive
    // reminder's reader) are direct siblings here — this Provider just
    // wraps the existing fragment so CatMascot can read the candidate Home
    // already resolved. See PersonalizedInsightBridge.tsx.
    <PersonalizedInsightBridgeProvider>
      <Home
        key={`${session.user.id}:${workspace?.workspaceType}:${workspace?.workspaceUserId}`}
        workspace={workspace}
        workspaceError={workspaceError}
        tasks={tasks}
        setTasks={setTasks}
        user={user}
        setUser={setUser}
        handleLogout={handleLogout}
        theme={theme}
        setTheme={handleSetTheme}
        taskDataStatus={taskDataStatus}
      />
      <div className={isVirtualPetOpen ? 'hidden' : 'floating-companions relative z-[80] isolate'}>
        {/* PHASE TODO-CAT-CACHE: keyed + userId-sourced from
            session.user.id, same rationale as TodoVirtualPet below —
            CatMascot's own account-sensitive presentation cache
            (snabbb_cat:<userId>:<key>) must never bleed across a direct
            A -> B account switch, and `key` forces the clean remount that
            guarantees it. */}
        <CatMascot key={session.user.id} userId={session.user.id} onCatClick={() => setIsVirtualPetOpen(true)} />
        <MolarAIFloat
          key={session.user.id}
          userContext={aiContext}
          onPetToggle={() => setIsVirtualPetOpen(true)}
          tasks={tasks}
          taskDataStatus={taskDataStatus}
        />
      </div>
      <TodoVirtualPet
        // Keyed and userId-sourced from `session.user.id` (the raw
        // Supabase auth identity), NOT `user.user_id` — `user` starts as
        // `DEFAULT_USER`'s hardcoded placeholder UUID and only catches up
        // to the real identity via the separate async profile fetch in
        // `syncUserAndDataFromDatabase`, while `session` is set
        // immediately/atomically on every real auth transition (including
        // a direct account switch via `onAuthStateChange`, which sets
        // `session` synchronously before that same async fetch even
        // starts). This component only ever renders past the `!session`
        // early return above, so `session.user.id` is always a real,
        // stable id here. `key` forces a full unmount/remount of
        // `TodoVirtualPet` (and therefore `SharedVirtualPet`) on any
        // identity change — including a direct A -> B swap that never
        // passes through a `session === null` state — so no stale
        // previous-user repository/cache identity can persist once a
        // different user becomes active.
        key={session.user.id}
        isOpen={isVirtualPetOpen}
        onClose={() => setIsVirtualPetOpen(false)}
        userId={session.user.id}
        extraGames={[
          {
            id: 'meowdoku',
            title: 'Meowdoku',
            iconUrl: '/games/meowdoku/cover-148.png',
            onSelect: () => setIsMeowdokuOpen(true),
          },
        ]}
      />
      {/* Meowdoku is already live/user-facing in Production (legacy
          VirtualPet/{GamePage,RoomMenus}.tsx) — exposed here as a 4th game
          via SharedVirtualPet's extraGames slot instead. Rendered as a
          sibling ABOVE SharedVirtualPet's own z-[1000] overlay (z-[1100],
          the proven value for this exact sibling-hidden-under-
          SharedVirtualPet bug class) so it never renders invisibly behind
          it; closing it leaves SharedVirtualPet's Games room still open
          underneath, matching Production's existing behavior. */}
      <MeowdokuLauncher
        isOpen={isMeowdokuOpen}
        onClose={() => setIsMeowdokuOpen(false)}
        userId={session.user.id}
      />
    </PersonalizedInsightBridgeProvider>
  );
}
