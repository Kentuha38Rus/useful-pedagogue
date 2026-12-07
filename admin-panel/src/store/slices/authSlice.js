import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../../utils/api';

const getErrorMessage = (err) => {
  if (err.response?.data?.message) return err.response.data.message;
  if (err.message) return err.message;
  return 'Произошла ошибка';
};

export const login = createAsyncThunk(
  'auth/login',
  async ({ identifier, password }, thunkAPI) => {
    try {
      const res = await api.post('/auth/login', {
        identifier,
        password,
        client: 'admin-panel',
      });
      const { accessToken, user } = res.data;
      if (res.data.requires2FA) return res.data;
      if (accessToken) localStorage.setItem('token', accessToken);
      // refreshToken сервер хранит в httpOnly cookie, в localStorage его больше нет
      localStorage.removeItem('refreshToken');
      return user;
    } catch (err) {
      return thunkAPI.rejectWithValue(getErrorMessage(err));
    }
  }
);

export const setupTwoFactor = createAsyncThunk(
  'auth/setupTwoFactor',
  async ({ challengeToken }, thunkAPI) => {
    try {
      const res = await api.post('/auth/2fa/setup', { challengeToken });
      return res.data;
    } catch (err) {
      return thunkAPI.rejectWithValue(
        getErrorMessage(err) || 'Не удалось получить QR-код'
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
        getErrorMessage(err) || 'Не удалось включить 2FA'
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
      return thunkAPI.rejectWithValue(getErrorMessage(err) || 'Неверный код');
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
        getErrorMessage(err) || 'Неверный код восстановления'
      );
    }
  }
);

export const loadUser = createAsyncThunk('auth/loadUser', async (_, thunkAPI) => {
  try {
    const res = await api.get('/users/me');
    return res.data;
  } catch (err) {
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    return thunkAPI.rejectWithValue(getErrorMessage(err));
  }
});

export const logout = createAsyncThunk('auth/logout', async () => {
  try {
    // Просим сервер стереть httpOnly cookie и отозвать refresh-токен
    await api.post('/auth/logout');
  } catch (err) {
    // Если сервер недоступен, локально сессию всё равно закрываем
    console.warn('Logout request failed:', err.message);
  }
  localStorage.removeItem('token');
  localStorage.removeItem('refreshToken');
  return null;
});

const AUTH_CACHE_KEY = 'adminAuthCacheV1';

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
  isAuthenticated: !!cachedUser,
  // Если пользователь есть в кэше — интерфейс показываем сразу.
  loading: false,
  loginLoading: false,
  error: null,
  initialized: !!cachedUser,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
    forceInitialized: (state) => {
      state.initialized = true;
      state.loading = false;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(login.pending, (state) => {
        state.loginLoading = true;
        state.error = null;
      })
      .addCase(login.fulfilled, (state, action) => {
        state.loginLoading = false;
        if (action.payload?.requires2FA) return;
        state.isAuthenticated = true;
        state.user = action.payload;
        state.initialized = true;
        cacheUser(action.payload);
      })
      .addCase(login.rejected, (state, action) => {
        state.loginLoading = false;
        state.error = action.payload || 'Ошибка входа';
        state.initialized = true;
      })
      .addCase(verifyTwoFactor.pending, (state) => {
        state.loginLoading = true;
        state.error = null;
      })
      .addCase(verifyTwoFactor.fulfilled, (state, action) => {
        state.loginLoading = false;
        state.isAuthenticated = true;
        state.user = action.payload.user;
        state.initialized = true;
        cacheUser(action.payload.user);
      })
      .addCase(verifyTwoFactor.rejected, (state, action) => {
        state.loginLoading = false;
        state.error = action.payload || 'Неверный код';
      })
      .addCase(enableTwoFactor.pending, (state) => {
        state.loginLoading = true;
        state.error = null;
      })
      .addCase(enableTwoFactor.fulfilled, (state, action) => {
        state.loginLoading = false;
        state.isAuthenticated = true;
        state.user = action.payload.user;
        state.initialized = true;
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
        state.isAuthenticated = true;
        state.user = action.payload.user;
        state.initialized = true;
        cacheUser(action.payload.user);
      })
      .addCase(recoveryTwoFactor.rejected, (state, action) => {
        state.loginLoading = false;
        state.error = action.payload || 'Неверный код восстановления';
      })
      .addCase(loadUser.pending, (state) => {
        if (!state.user) state.loading = true;
      })
      .addCase(loadUser.fulfilled, (state, action) => {
        state.loading = false;
        state.isAuthenticated = true;
        state.user = action.payload;
        state.initialized = true;
        cacheUser(action.payload);
      })
      .addCase(loadUser.rejected, (state) => {
        state.loading = false;
        state.isAuthenticated = false;
        state.user = null;
        state.initialized = true;
        clearCachedUser();
      })
      .addCase(logout.fulfilled, (state) => {
        state.isAuthenticated = false;
        state.user = null;
        state.loginLoading = false;
        state.initialized = true;
        clearCachedUser();
      });
  },
});

export const { clearError, forceInitialized } = authSlice.actions;
export default authSlice.reducer;