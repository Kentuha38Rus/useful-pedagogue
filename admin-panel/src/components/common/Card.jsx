import React from 'react';

const Card = ({ children, style, ...props }) => {
  return (
    <div
      {...props}
      style={{
        background: 'white',
        border: '1px solid #dbe4ef',
        borderRadius: '14px',
        boxShadow: '0 8px 24px rgba(44, 62, 80, 0.06)',
        padding: '16px',
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export default Card;
