import React from 'react';

const Button = ({ children, variant = 'primary', className = '', ...props }) => {
  const styles = {
    primary: {
      background: 'linear-gradient(135deg, #2c3e50 0%, #4f8fc9 100%)',
      color: 'white',
      boxShadow: '0 6px 16px rgba(44, 62, 80, 0.18)',
    },
    danger: {
      background: '#c0392b',
      color: 'white',
      boxShadow: '0 6px 16px rgba(192, 57, 43, 0.16)',
    },
    default: {
      background: '#eaf3fb',
      color: '#2c3e50',
      border: '1px solid #dbe4ef',
    },
  };
  const style = styles[variant] || styles.default;

  return (
    <button
      {...props}
      className={`btn btn--${variant}${className ? ` ${className}` : ''}`}
      style={{
        padding: '9px 16px',
        border: '1px solid transparent',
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
