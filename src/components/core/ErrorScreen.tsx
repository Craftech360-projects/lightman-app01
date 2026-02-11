'use client';

import React, { useState, useEffect, useRef } from 'react';

interface ErrorScreenProps {
  message: string;
  retryIn?: number; // seconds until auto-retry
  onRetry?: () => void;
}

export function ErrorScreen(props: ErrorScreenProps) {
  var message = props.message;
  var retryIn = props.retryIn;
  var onRetry = props.onRetry;

  var countdownTuple = useState(retryIn || 0);
  var countdown = countdownTuple[0];
  var setCountdown = countdownTuple[1];

  var timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(function () {
    if (!retryIn || retryIn <= 0) return;

    setCountdown(retryIn);

    timerRef.current = setInterval(function () {
      setCountdown(function (prev: number) {
        if (prev <= 1) {
          if (timerRef.current !== null) {
            clearInterval(timerRef.current);
            timerRef.current = null;
          }
          if (onRetry) {
            onRetry();
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return function () {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [retryIn, onRetry]);

  // ---- Styles ----

  var containerStyle: React.CSSProperties = {
    position: 'fixed',
    top: 0,
    left: 0,
    width: '100vw',
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0a0a0a',
    color: '#e0e0e0',
    fontFamily: "'DM Sans', 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
    zIndex: 9999,
    overflow: 'hidden',
  };

  var logoStyle: React.CSSProperties = {
    fontSize: '14px',
    fontWeight: 600,
    letterSpacing: '6px',
    textTransform: 'uppercase' as const,
    color: '#555',
    marginBottom: '48px',
  };

  var iconContainerStyle: React.CSSProperties = {
    width: '56px',
    height: '56px',
    borderRadius: '50%',
    border: '2px solid #331a1a',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: '28px',
  };

  var iconStyle: React.CSSProperties = {
    fontSize: '24px',
    color: '#cc4444',
    fontWeight: 300,
    lineHeight: 1,
  };

  var messageStyle: React.CSSProperties = {
    fontSize: '14px',
    color: '#999',
    letterSpacing: '0.3px',
    textAlign: 'center',
    maxWidth: '400px',
    lineHeight: '1.6',
    marginBottom: '32px',
    padding: '0 24px',
  };

  var countdownStyle: React.CSSProperties = {
    fontSize: '12px',
    color: '#555',
    letterSpacing: '0.5px',
    marginBottom: '20px',
  };

  var buttonStyle: React.CSSProperties = {
    background: 'none',
    border: '1px solid #333',
    color: '#999',
    fontSize: '12px',
    letterSpacing: '2px',
    textTransform: 'uppercase' as const,
    padding: '10px 28px',
    cursor: 'pointer',
    transition: 'border-color 0.2s, color 0.2s',
    fontFamily: 'inherit',
  };

  var keyframes = [
    '@keyframes lm-error-fade-in {',
    '  0% { opacity: 0; transform: translateY(8px); }',
    '  100% { opacity: 1; transform: translateY(0); }',
    '}',
  ].join('\n');

  var contentStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    animation: 'lm-error-fade-in 0.4s ease-out',
  };

  return (
    <div style={containerStyle}>
      <style dangerouslySetInnerHTML={{ __html: keyframes }} />
      <div style={contentStyle}>
        <div style={logoStyle}>LIGHTMAN</div>
        <div style={iconContainerStyle}>
          <span style={iconStyle}>!</span>
        </div>
        <div style={messageStyle}>{message}</div>
        {retryIn && retryIn > 0 && countdown > 0 ? (
          <div style={countdownStyle}>
            {'Retrying in ' + countdown + 's'}
          </div>
        ) : null}
        {onRetry ? (
          <button
            style={buttonStyle}
            onClick={onRetry}
            onMouseOver={function (e) {
              var target = e.currentTarget;
              target.style.borderColor = '#666';
              target.style.color = '#ccc';
            }}
            onMouseOut={function (e) {
              var target = e.currentTarget;
              target.style.borderColor = '#333';
              target.style.color = '#999';
            }}
          >
            Retry Now
          </button>
        ) : null}
      </div>
    </div>
  );
}
