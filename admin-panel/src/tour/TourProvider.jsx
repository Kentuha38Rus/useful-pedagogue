import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { findSectionByKey, findSectionByPath, TOUR_ORDER } from './tourSteps';

const TourContext = createContext(null);

const ENABLED_KEY = 'adminTourEnabled';

const seenStorageKey = () => {
  try {
    return localStorage.getItem('adminTrainingMode') === '1'
      ? 'adminTourSeenTraining'
      : 'adminTourSeen';
  } catch (_) {
    return 'adminTourSeen';
  }
};

const readSeen = () => {
  try {
    return JSON.parse(localStorage.getItem(seenStorageKey()) || '{}') || {};
  } catch (_) {
    return {};
  }
};

const writeSeen = (map) => {
  try {
    localStorage.setItem(seenStorageKey(), JSON.stringify(map));
  } catch (_) {
    /* localStorage может быть недоступен */
  }
};

const isAdminArea = () => Boolean(document.querySelector('.admin-shell'));

/** Прямоугольник, охватывающий все подсвечиваемые элементы. */
const unionRect = (elements) => {
  const rects = (elements || [])
    .map((element) => {
      try {
        return element.getBoundingClientRect();
      } catch (_) {
        return null;
      }
    })
    .filter((rect) => rect && (rect.width > 0 || rect.height > 0));

  if (!rects.length) return null;

  const top = Math.min(...rects.map((rect) => rect.top));
  const left = Math.min(...rects.map((rect) => rect.left));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));
  const right = Math.max(...rects.map((rect) => rect.right));

  return { top, left, bottom, right, width: right - left, height: bottom - top };
};

export const useTour = () =>
  useContext(TourContext) || {
    enabled: false,
    setEnabled: () => {},
    start: () => {},
    startForPath: () => {},
    stop: () => {},
    resetProgress: () => {},
  };

const TourOverlay = ({
  section,
  step,
  stepIndex,
  rect,
  onNext,
  onPrev,
  onStop,
  nextTitle,
  chainIndex,
  chainTotal,
}) => {
  const width = 380;
  const total = section.steps.length;
  const isLast = stepIndex === total - 1;

  const estimatedHeight = step.tip ? 330 : 280;

  let top;
  let left;
  if (rect) {
    const below = rect.bottom + 14;
    top =
      below + estimatedHeight < window.innerHeight
        ? below
        : Math.max(12, rect.top - estimatedHeight - 14);
    left = Math.min(
      Math.max(12, rect.left + rect.width / 2 - width / 2),
      window.innerWidth - width - 12
    );
  } else {
    top = Math.max(12, (window.innerHeight - estimatedHeight) / 2);
    left = Math.max(12, (window.innerWidth - width) / 2);
  }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 2100 }} onClick={() => onStop()}>
      {rect ? (
        <div
          style={{
            position: 'fixed',
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
            borderRadius: 14,
            border: '2px solid #60a5fa',
            boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.66)',
            pointerEvents: 'none',
            transition: 'all .2s ease',
          }}
        />
      ) : (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.66)' }} />
      )}

      <div
        style={{
          position: 'fixed',
          top,
          left,
          width,
          zIndex: 2102,
          background: '#fff',
          borderRadius: 14,
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.4)',
          overflow: 'hidden',
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <div
          style={{
            background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
            color: '#fff',
            padding: '12px 16px',
          }}
        >
          <div style={{ fontSize: 11, opacity: 0.85 }}>
            {section.icon} {section.title}
            {chainPos >= 0 && chainTotal > 1
              ? ` · раздел ${chainIndex + 1} из ${chainTotal}`
              : ''}{' '}
            · шаг {stepIndex + 1} из {total}
          </div>
          <div style={{ fontSize: 16, fontWeight: 700, marginTop: 3 }}>{step.title}</div>
        </div>

        <div style={{ padding: 16 }}>
          <div style={{ fontSize: 13, lineHeight: 1.55, color: '#334155' }}>{step.body}</div>

          {step.tip && (
            <div
              style={{
                marginTop: 12,
                padding: '10px 12px',
                borderRadius: 10,
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                color: '#1e3a8a',
                fontSize: 12.5,
                lineHeight: 1.5,
              }}
            >
              <strong>Что будет: </strong>
              {step.tip}
            </div>
          )}

          <div style={{ height: 4, borderRadius: 4, background: '#e2e8f0', marginTop: 14 }}>
            <div
              style={{
                height: 4,
                borderRadius: 4,
                width: `${((stepIndex + 1) / total) * 100}%`,
                background: 'linear-gradient(90deg, #2563eb, #7c3aed)',
                transition: 'width .25s ease',
              }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: 14,
              gap: 8,
            }}
          >
            <button
              type="button"
              onClick={() => onStop()}
              style={{
                border: 'none',
                background: 'transparent',
                color: '#64748b',
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              Пропустить
            </button>

            <div style={{ display: 'flex', gap: 8 }}>
              {stepIndex > 0 && (
                <button
                  type="button"
                  onClick={onPrev}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  Назад
                </button>
              )}
              <button
                type="button"
                onClick={onNext}
                style={{
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: 'none',
                  background: 'linear-gradient(135deg, #2563eb, #7c3aed)',
                  color: '#fff',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                {isLast
                  ? nextTitle
                    ? `Дальше: ${nextTitle}`
                    : 'Готово'
                  : 'Далее'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const TourProvider = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();

  const [enabled, setEnabledState] = useState(() => {
    try {
      return localStorage.getItem(ENABLED_KEY) !== '0';
    } catch (_) {
      return true;
    }
  });
  const [activeKey, setActiveKey] = useState(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const [pendingKey, setPendingKey] = useState(null);

  const section = activeKey ? findSectionByKey(activeKey) : null;
  const step = section ? section.steps[stepIndex] : null;
  const currentSection = findSectionByPath(location.pathname);

  const chainPos = activeKey ? TOUR_ORDER.indexOf(activeKey) : -1;
  const nextKey = chainPos >= 0 ? TOUR_ORDER[chainPos + 1] : null;
  const nextSection = nextKey ? findSectionByKey(nextKey) : null;

  const markSeen = useCallback((key) => {
    if (!key) return;
    const seen = readSeen();
    seen[key] = true;
    writeSeen(seen);
  }, []);

  const start = useCallback((key) => {
    const target = findSectionByKey(key);
    if (!target) return;
    if (!isAdminArea()) return;
    setActiveKey(key);
    setStepIndex(0);
    setRect(null);
  }, []);

  const stop = useCallback(
    (mark = true) => {
      if (mark && activeKey) markSeen(activeKey);
      setActiveKey(null);
      setStepIndex(0);
      setRect(null);
      setPendingKey(null);
    },
    [activeKey, markSeen]
  );

  const next = useCallback(() => {
    if (!section) return;
    if (stepIndex < section.steps.length - 1) {
      setStepIndex((value) => value + 1);
      return;
    }

    markSeen(activeKey);

    // После последнего шага переходим в следующий раздел обучения
    if (nextSection) {
      setPendingKey(nextSection.key);
      setActiveKey(null);
      setStepIndex(0);
      setRect(null);
      navigate(nextSection.path);
    } else {
      stop(true);
    }
  }, [section, stepIndex, activeKey, markSeen, nextSection, navigate, stop]);

  const prev = useCallback(() => {
    setStepIndex((value) => Math.max(0, value - 1));
  }, []);

  const startForPath = useCallback(
    (path) => {
      const target = findSectionByPath(path);
      if (!target) return;
      if (location.pathname === path) start(target.key);
      else {
        setPendingKey(target.key);
        navigate(path);
      }
    },
    [location.pathname, navigate, start]
  );

  const setEnabled = useCallback(
    (value) => {
      try {
        localStorage.setItem(ENABLED_KEY, value ? '1' : '0');
      } catch (_) {
        /* noop */
      }
      setEnabledState(value);
      if (!value) {
        setActiveKey(null);
        setStepIndex(0);
        setPendingKey(null);
      } else if (currentSection && isAdminArea()) {
        setActiveKey(currentSection.key);
        setStepIndex(0);
      }
    },
    [currentSection]
  );

  const resetProgress = useCallback(() => {
    writeSeen({});
    setActiveKey(null);
    setStepIndex(0);
  }, []);

  // Не показываем обучение вне админки (например, на странице входа)
  useEffect(() => {
    if (activeKey && !isAdminArea()) {
      setActiveKey(null);
      setStepIndex(0);
      setRect(null);
    }
  }, [location.pathname, activeKey]);

  // Закрываем экскурсию, если ушли с её страницы
  useEffect(() => {
    if (!activeKey) return;
    const target = findSectionByKey(activeKey);
    if (!target || target.path !== location.pathname) {
      setActiveKey(null);
      setStepIndex(0);
      setRect(null);
    }
  }, [location.pathname, activeKey]);

  // Автозапуск на странице, которую ещё не проходили
  useEffect(() => {
    if (!enabled || activeKey || pendingKey) return undefined;
    const target = findSectionByPath(location.pathname);
    if (!target) return undefined;
    if (readSeen()[target.key]) return undefined;
    if (!isAdminArea()) return undefined;

    const timer = setTimeout(() => {
      if (!isAdminArea()) return;
      setActiveKey(target.key);
      setStepIndex(0);
    }, 900);
    return () => clearTimeout(timer);
  }, [enabled, location.pathname, activeKey, pendingKey]);

  // Переход на страницу для экскурсии из справочника
  useEffect(() => {
    if (!pendingKey) return undefined;
    const target = findSectionByKey(pendingKey);
    if (target && location.pathname === target.path) {
      const timer = setTimeout(() => {
        if (!isAdminArea()) return;
        setActiveKey(pendingKey);
        setStepIndex(0);
        setPendingKey(null);
      }, 500);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [pendingKey, location.pathname]);

  // Измерение подсвечиваемых элементов + управление мобильным меню
  useEffect(() => {
    if (!step) {
      setRect(null);
      return undefined;
    }

    // Подготовка шага: например, раскрыть карточку с занятиями
    if (step.prepare) {
      try {
        step.prepare();
      } catch (_) {
        /* noop */
      }
    }

    const resolveElements = () => {
      try {
        const found = step.target ? step.target() : null;
        if (!found) return [];
        if (Array.isArray(found)) return found.filter(Boolean);
        if (found.length !== undefined && !found.getBoundingClientRect) {
          return Array.from(found).filter(Boolean);
        }
        return [found];
      } catch (_) {
        return [];
      }
    };

    let elements = resolveElements().filter(
      (element) => element && element.getBoundingClientRect
    );

    if (!elements.length) {
      // Элемент мог ещё не отрисоваться — попробуем позже
      setRect(null);
    }

    // На телефоне подсветка пункта меню должна открыть меню
    const first = elements[0] || null;
    const inSidebar = Boolean(
      first && first.closest && first.closest('.admin-sidebar')
    );
    const sidebar = document.querySelector('.admin-sidebar');
    const sidebarOpen = Boolean(sidebar && sidebar.classList.contains('is-open'));

    if (inSidebar && !sidebarOpen) {
      window.dispatchEvent(new CustomEvent('admin-tour:open-menu'));
    } else if (!inSidebar && sidebarOpen) {
      window.dispatchEvent(new CustomEvent('admin-tour:close-menu'));
    }

    if (first) {
      try {
        first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch (_) {
        /* noop */
      }
    }

    const measure = () => {
      const current = resolveElements().filter(
        (element) => element && element.getBoundingClientRect
      );
      const target = current.length ? current : elements;
      if (!target.length) {
        setRect(null);
        return;
      }
      setRect(unionRect(target));
    };

    const timer = setTimeout(measure, 450);
    const lateTimer = setTimeout(measure, 1300);
    const lateTimer2 = setTimeout(measure, 2500);

    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      clearTimeout(timer);
      clearTimeout(lateTimer);
      clearTimeout(lateTimer2);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step, activeKey, stepIndex]);

  // Клавиатура
  useEffect(() => {
    if (!section) return undefined;
    const handler = (event) => {
      if (event.key === 'Escape') stop(true);
      if (event.key === 'ArrowRight') next();
      if (event.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [section, next, prev, stop]);

  const inAdmin = isAdminArea();

  const value = {
    enabled,
    setEnabled,
    start,
    startForPath,
    stop,
    resetProgress,
    activeKey,
  };

  return (
    <TourContext.Provider value={value}>
      {children}

      {section && step && (
        <TourOverlay
          section={section}
          step={step}
          stepIndex={stepIndex}
          rect={rect}
          onNext={next}
          onPrev={prev}
          onStop={stop}
          nextTitle={nextSection ? nextSection.title : null}
          chainIndex={chainPos}
          chainTotal={TOUR_ORDER.length}
        />
      )}

      {enabled && !section && currentSection && inAdmin && (
        <button
          type="button"
          onClick={() => start(currentSection.key)}
          title={`Обучение: ${currentSection.title}`}
          style={{
            position: 'fixed',
            right: 22,
            bottom: 22,
            zIndex: 1500,
            width: 52,
            height: 52,
            borderRadius: '50%',
            border: 'none',
            background: 'linear-gradient(135deg, #2563eb, #7c3aed)',
            color: '#fff',
            fontSize: 22,
            cursor: 'pointer',
            boxShadow: '0 10px 24px rgba(37, 99, 235, 0.45)',
          }}
        >
          🎓
        </button>
      )}
    </TourContext.Provider>
  );
};
