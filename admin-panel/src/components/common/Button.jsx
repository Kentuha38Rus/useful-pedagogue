import React from 'react';

const Button = ({ children, variant = 'primary', className = '', ...props }) => {
  const styles = {
    primary: {
      background: '#3F4A56',
      color: '#A9C9EA',
      boxShadow: '0 6px 16px rgba(63, 74, 86, 0.18)',
    },
    danger: {
      background: '#3F4A56',
      color: '#A9C9EA',
      boxShadow: '0 6px 16px rgba(63, 74, 86, 0.16)',
    },
    default: {
      background: '#3F4A56',
      color: '#A9C9EA',
      boxShadow: '0 6px 16px rgba(63, 74, 86, 0.12)',
    },
  };
  const style = styles[variant] || styles.default;

  return (
    <button
      {...props}
      className={`btn btn--${variant}${className ? ` ${className}` : ''}`}
      style={{
        padding: '9px 16px',
        border: '1px solid #3F4A56',
        borderRadius: '9px',
        cursor: 'pointer',
        fontSize: '14px',
        fontWeight: 600,
        ...style,
        ...props.style,
      }}
    >
      {children}
    </button>
  );
};

export default Button;
