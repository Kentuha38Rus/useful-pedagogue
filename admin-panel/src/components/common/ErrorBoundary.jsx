import React from 'react';

/**
 * Перехватывает ошибки рендера, чтобы вместо белого экрана
 * показать понятное сообщение и текст ошибки.
 */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    try {
      localStorage.setItem(
        'adminLastError',
        `${error?.message || error}\n${error?.stack || ''}\n${info?.componentStack || ''}`
      );
    } catch (_) {
      /* noop */
    }
    // eslint-disable-next-line no-console
    console.error('[admin] render error:', error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div style={{ padding: 24 }}>
        <div
          style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 12,
            padding: 20,
            maxWidth: 760,
          }}
        >
          <h2 style={{ marginTop: 0, color: '#b91c1c' }}>
            Что-то пошло не так на этой странице
          </h2>
          <p style={{ color: '#7f1d1d', fontSize: 14 }}>
            Данные не потеряны. Нажмите «Перезагрузить» — обычно этого достаточно.
            Если ошибка повторится, пришлите текст ниже.
          </p>
          <pre
            style={{
              background: '#fff',
              border: '1px solid #fecaca',
              borderRadius: 8,
              padding: 12,
              fontSize: 12,
              whiteSpace: 'pre-wrap',
              maxHeight: 260,
              overflow: 'auto',
            }}
          >
            {String(this.state.error?.message || this.state.error)}
          </pre>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              style={{
                padding: '8px 14px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#fff',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Попробовать снова
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '8px 14px',
                borderRadius: 8,
                border: 'none',
                background: '#3F4A56',
                color: '#A9C9EA',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Перезагрузить
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
