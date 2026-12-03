import React from 'react';

const Input = ({ className = '', ...props }) => {
  return (
    <input
      {...props}
      className={`input${className ? ` ${className}` : ''}`}
      style={{
        width: '100%',
        padding: '9px 11px',
        marginBottom: '10px',
        border: '1px solid #dbe4ef',
        borderRadius: '8px',
        background: '#fff',
        color: '#1f2937',
        fontSize: '14px',
        ...props.style,
      }}
    />
  );
};

export default Input;
