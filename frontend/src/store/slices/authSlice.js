import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../../utils/api';
import { getErrorMessage } from '../../utils/errors';
import { getImpersonation, stopImpersonation } from '../../utils/impersonation';

export const loadUser = createAsyncThunk('auth/loadUser', async (_, thunkAPI) => {
  try {
    const res = await api.get('/users/me');
    return res.data;
  } catch (err) {
    return thunkAPI.rejectWithValue(getErrorMessage(err, 'Не удалось загрузить пользователя'));
  }
});

export const fetchChildren = createAsyncThunk('auth/fetchChildren', async () => {
  const res = await api.get('/children');
  return res.data;
});

export const login = createAsyncThunk('auth/login', async (credentials, thunkAPI) => {
  try {
    const res = await api.post('/auth/login', { ...credentials, client: 'pwa' });
    const { accessToken, user } = res.data;
    if (res.data.requires2FA) return res.data;
    if (accessToken) localStorage.setItem('token', accessToken);
    return user;
  } catch (err) {
    return thunkAPI.rejectWithValue(getErrorMessage(err, 'Ошибка входа'));
  }
});

export const setupTwoFactor = createAsyncThunk(
  'auth/setupTwoFactor',
  async ({ challengeToken }, thunkAPI) => {
    try {
      const res = await api.post('/auth/2fa/setup', { challengeToken });
      return res.data;
    } catch (err) {
      return thunkAPI.rejectWithValue(
        getErrorMessage(err, 'Не удалось получить QR-код для 2FA')
      );
    }
  }
);

export const enableTwoFactor = createAsyncThunk(
  'auth/enableTwoFactor',
  async ({ challengeToken, code }, thunkAPI) => {
    try {
      const res = await api.post('/auth/2fa/enable', { challengeToken, code });
      if (res.data.accessToken) localStorage.setItem('token', res.data.accessToken);
      return res.data;
    } catch (err) {
      return thunkAPI.rejectWithValue(
        getErrorMessage(err, 'Не удалось включить 2FA')
      );
    }
  }
);

export const verifyTwoFactor = createAsyncThunk(
  'auth/verifyTwoFactor',
  async ({ challengeToken, code }, thunkAPI) => {
    try {
      const res = await api.post('/auth/2fa/verify', { challengeToken, code });
      if (res.data.accessToken) localStorage.setItem('token', res.data.accessToken);
      return res.data;
    } catch (err) {
      return thunkAPI.rejectWithValue(getErrorMessage(err, 'Неверный код 2FA'));
    }
  }
);

export const recoveryTwoFactor = createAsyncThunk(
  'auth/recoveryTwoFactor',
  async ({ challengeToken, code }, thunkAPI) => {
    try {
      const res = await api.post('/auth/2fa/recovery', { challengeToken, code });
      if (res.data.accessToken) localStorage.setItem('token', res.data.accessToken);
      return res.data;
    } catch (err) {
      return thunkAPI.rejectWithValue(
        getErrorMessage(err, 'Неверный код восстановления')
      );
    }
  }
);

export const register = createAsyncThunk('auth/register', async (userData, thunkAPI) => {
  try {
    const res = await api.post('/auth/register', userData);
    return res.data;
  } catch (err) {
    return thunkAPI.rejectWithValue(getErrorMessage(err, 'Ошибка регистрации'));
  }
});

export const logout = createAsyncThunk('auth/logout', async () => {
  try {
    await api.post('/auth/logout');
  } catch (err) {
    // Если сервер недоступен, локальную сессию всё равно закрываем
    console.warn('Logout request failed:', err.message);
  }
  localStorage.removeItem('token');
  stopImpersonation();
  return null;
});

export const fetchCourses = createAsyncThunk('auth/fetchCourses', async () => {
  const res = await api.get('/courses');
  return res.data;
});

export const addChildThunk = createAsyncThunk(
  'auth/addChildThunk',
  async (childData, thunkAPI) => {
    try {
      const res = await api.post('/children', childData);
      return res.data;
    } catch (err) {
      return thunkAPI.rejectWithValue(getErrorMessage(err, 'Не удалось добавить ребёнка'));
    }
  }
);

export const updateChildThunk = createAsyncThunk(
  'auth/updateChildThunk',
  async ({ id, ...data }, thunkAPI) => {
    try {
      const res = await api.patch(`/children/${id}`, data);
      return res.data;
    } catch (err) {
      return thunkAPI.rejectWithValue(getErrorMessage(err, 'Не удалось обновить ребёнка'));
    }
  }
);

export const removeChildThunk = createAsyncThunk(
  'auth/removeChildThunk',
  async (id, thunkAPI) => {
    try {
      await api.delete(`/children/${id}`);
      return id;
    } catch (err) {
      return thunkAPI.rejectWithValue(getErrorMessage(err, 'Не удалось удалить ребёнка'));
    }
  }
);

const initialImpersonation = getImpersonation();

const getStoredPushEnabled = () => {
  try {
    const stored = localStorage.getItem('pushEnabled');
    if (stored === null) return true;
    return stored === '1';
  } catch (error) {
    return true;
  }
};

const AUTH_CACHE_KEY = 'authCacheV1';

const readCachedUser = () => {
  try {
    if (!localStorage.getItem('token')) return null;
    const raw = localStorage.getItem(AUTH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.user ? parsed.user : null;
  } catch (_) {
    return null;
  }
};

const cacheUser = (user) => {
  try {
    if (!user) {
      localStorage.removeItem(AUTH_CACHE_KEY);
      return;
    }
    localStorage.setItem(AUTH_CACHE_KEY, JSON.stringify({ user }));
  } catch (_) {
    /* приватный режим — не критично */
  }
};

const clearCachedUser = () => {
  try {
    localStorage.removeItem(AUTH_CACHE_KEY);
  } catch (_) {
    /* ignore */
  }
};

const cachedUser = readCachedUser();

const initialState = {
  user: cachedUser,
  children: [],
  courses: [],
  settings: { pushEnabled: getStoredPushEnabled() },
  isAuthenticated: !!cachedUser,
  tenant: cachedUser?.tenantSlug
    ? {
        id: cachedUser.tenantId,
        slug: cachedUser.tenantSlug,
        name: cachedUser.tenantName,
      }
    : null,
  isPlatformAdmin:
    !!cachedUser?.isPlatformAdmin || cachedUser?.role === 'platform_admin',
  effectiveRole: cachedUser?.effectiveRole || cachedUser?.role || null,
  impersonation: initialImpersonation,
  // Если пользователь есть в кэше — шапку и меню показываем сразу.
  loading: !cachedUser,
  loginLoading: false,
  registerLoading: false,
  error: null,
};

const applyUserToState = (state, user) => {
  state.user = user;
  state.isAuthenticated = !!user;
  state.isPlatformAdmin =
    !!user?.isPlatformAdmin || user?.role === 'platform_admin';
  state.effectiveRole = user?.effectiveRole || user?.role || null;
  state.impersonation = getImpersonation();

  if (user?.tenantSlug) {
    state.tenant = {
      id: user.tenantId,
      slug: user.tenantSlug,
      name: user.tenantName,
    };
  } else {
    state.tenant = null;
  }
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    addChild: (state, action) => {
      state.children.push(action.payload);
    },
    updateChild: (state, action) => {
      const idx = state.children.findIndex((c) => c.id === action.payload.id);
      if (idx !== -1) state.children[idx] = action.payload;
    },
    removeChild: (state, action) => {
      state.children = state.children.filter((c) => c.id !== action.payload);
    },
    updateSettings: (state, action) => {
      state.settings = { ...state.settings, ...action.payload };
      if (action.payload && action.payload.pushEnabled !== undefined) {
        try {
          localStorage.setItem(
            'pushEnabled',
            action.payload.pushEnabled ? '1' : '0'
          );
        } catch (error) {
          // localStorage может быть недоступен (приватный режим) — не критично
        }
      }
    },
    markConsented: (state) => {
      if (state.user) {
        state.user = { ...state.user, hasConsented: true };
        cacheUser(state.user);
      }
    },
    setUser: (state, action) => {
      applyUserToState(state, action.payload);
      cacheUser(action.payload);
    },
    refreshImpersonation: (state) => {
      state.impersonation = getImpersonation();
    },
    clearAuth: (state) => {
      state.user = null;
      state.children = [];
      state.isAuthenticated = false;
      state.tenant = null;
      state.isPlatformAdmin = false;
      state.effectiveRole = null;
      state.impersonation = null;
      clearCachedUser();
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loadUser.pending, (state) => {
        if (!state.user) state.loading = true;
      })
      .addCase(loadUser.fulfilled, (state, action) => {
        state.loading = false;
        applyUserToState(state, action.payload);
        cacheUser(action.payload);
      })
      .addCase(loadUser.rejected, (state) => {
        state.loading = false;
        state.isAuthenticated = false;
        state.user = null;
        state.children = [];
        state.tenant = null;
        state.isPlatformAdmin = false;
        state.effectiveRole = null;
        state.impersonation = null;
        clearCachedUser();
      })
      .addCase(fetchChildren.fulfilled, (state, action) => {
        state.children = action.payload;
      })
      .addCase(login.pending, (state) => {
        state.loginLoading = true;
        state.error = null;
      })
      .addCase(login.fulfilled, (state, action) => {
        state.loginLoading = false;
        // Без этого после входа остаётся глобальный экран «Загрузка...»
        state.loading = false;

        // Для админа/платформенного админа сервер вернул challenge на 2FA.
        if (action.payload?.requires2FA) return;

        applyUserToState(state, action.payload);
        cacheUser(action.payload);
      })
      .addCase(login.rejected, (state, action) => {
        state.loginLoading = false;
        state.loading = false;
        state.error = action.payload || 'Ошибка входа';
      })
      .addCase(verifyTwoFactor.pending, (state) => {
        state.loginLoading = true;
        state.error = null;
      })
      .addCase(verifyTwoFactor.fulfilled, (state, action) => {
        state.loginLoading = false;
        state.loading = false;
        applyUserToState(state, action.payload.user);
        cacheUser(action.payload.user);
      })
      .addCase(verifyTwoFactor.rejected, (state, action) => {
        state.loginLoading = false;
        state.error = action.payload || 'Неверный код 2FA';
      })
      .addCase(enableTwoFactor.pending, (state) => {
        state.loginLoading = true;
        state.error = null;
      })
      .addCase(enableTwoFactor.fulfilled, (state, action) => {
        state.loginLoading = false;
        state.loading = false;
        applyUserToState(state, action.payload.user);
        cacheUser(action.payload.user);
      })
      .addCase(enableTwoFactor.rejected, (state, action) => {
        state.loginLoading = false;
        state.error = action.payload || 'Не удалось включить 2FA';
      })
      .addCase(recoveryTwoFactor.pending, (state) => {
        state.loginLoading = true;
        state.error = null;
      })
      .addCase(recoveryTwoFactor.fulfilled, (state, action) => {
        state.loginLoading = false;
        state.loading = false;
        applyUserToState(state, action.payload.user);
        cacheUser(action.payload.user);
      })
      .addCase(recoveryTwoFactor.rejected, (state, action) => {
        state.loginLoading = false;
        state.error = action.payload || 'Неверный код восстановления';
      })
      .addCase(register.pending, (state) => {
        state.registerLoading = true;
        state.error = null;
      })
      .addCase(register.fulfilled, (state) => {
        state.registerLoading = false;
      })
      .addCase(register.rejected, (state, action) => {
        state.registerLoading = false;
        state.error = action.payload || 'Ошибка регистрации';
      })
      .addCase(logout.fulfilled, (state) => {
        state.isAuthenticated = false;
        state.user = null;
        state.children = [];
        state.tenant = null;
        state.isPlatformAdmin = false;
        state.effectiveRole = null;
        state.impersonation = null;
        state.loading = false;
        state.loginLoading = false;
        state.registerLoading = false;
        clearCachedUser();
      })
      .addCase(fetchCourses.fulfilled, (state, action) => {
        state.courses = action.payload;
      })
      .addCase(addChildThunk.fulfilled, (state, action) => {
        state.children.push(action.payload);
      })
      .addCase(updateChildThunk.fulfilled, (state, action) => {
        const idx = state.children.findIndex((c) => c.id === action.payload.id);
        if (idx !== -1) state.children[idx] = action.payload;
      })
      .addCase(removeChildThunk.fulfilled, (state, action) => {
        state.children = state.children.filter((c) => c.id !== action.payload);
      });
  },
});

export const {
  addChild,
  updateChild,
  removeChild,
  updateSettings,
  markConsented,
  setUser,
  clearAuth,
  refreshImpersonation,
} = authSlice.actions;

export default authSlice.reducer;