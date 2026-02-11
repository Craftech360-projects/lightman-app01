'use client';

import { useEffect, useState, useCallback } from 'react';
import { config } from '@/lib/config';

type BootState = 'checking' | 'registered' | 'unregistered' | 'registering' | 'error';

export default function HomePage() {
  const [bootState, setBootState] = useState<BootState>('checking');
  const [serverUrl, setServerUrl] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState('Checking device registration...');

  const checkRegistration = useCallback(async function checkRegistration() {
    setBootState('checking');
    setStatusMessage('Checking device registration...');
    setErrorMessage('');

    let deviceId: string | null = null;
    let apiKey: string | null = null;

    try {
      deviceId = localStorage.getItem('lightman_device_id');
      apiKey = localStorage.getItem('lightman_api_key');
    } catch (err) {
      // localStorage may not be available in some environments
      setBootState('unregistered');
      try {
        setServerUrl(config().apiUrl.replace('/api', ''));
      } catch (_e) {
        setServerUrl('');
      }
      return;
    }

    if (!deviceId || !apiKey) {
      setBootState('unregistered');
      try {
        setServerUrl(config().apiUrl.replace('/api', ''));
      } catch (_e) {
        setServerUrl('');
      }
      return;
    }

    try {
      setStatusMessage('Loading device configuration...');
      const cfg = config();
      const response = await fetch(cfg.apiUrl + '/devices/' + deviceId + '/config', {
        headers: { 'Authorization': 'Bearer ' + apiKey },
      });

      if (response.status === 401) {
        try {
          localStorage.removeItem('lightman_device_id');
          localStorage.removeItem('lightman_api_key');
        } catch (_e) {
          // Ignore localStorage errors
        }
        setBootState('unregistered');
        setServerUrl(cfg.apiUrl.replace('/api', ''));
        return;
      }

      if (!response.ok) {
        throw new Error('Server returned ' + response.status);
      }

      const data = await response.json();

      if (data.data && data.data.assignedApp && data.data.assignedApp.url) {
        setStatusMessage('Redirecting to assigned app...');
        setBootState('registered');
        setTimeout(function () {
          window.location.href = data.data.assignedApp.url;
        }, 1000);
      } else {
        setStatusMessage('No app assigned. Waiting for assignment...');
        setBootState('registered');
        const pollInterval = setInterval(async function () {
          try {
            const res = await fetch(cfg.apiUrl + '/devices/' + deviceId + '/config', {
              headers: { 'Authorization': 'Bearer ' + apiKey },
            });
            const d = await res.json();
            if (d.data && d.data.assignedApp && d.data.assignedApp.url) {
              clearInterval(pollInterval);
              window.location.href = d.data.assignedApp.url;
            }
          } catch (_e) {
            // Silently retry on next interval
          }
        }, 10000);
        // Store interval ID for potential cleanup
        return function () {
          clearInterval(pollInterval);
        };
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Connection failed');
      setBootState('error');
    }
  }, []);

  useEffect(function () {
    checkRegistration();
  }, [checkRegistration]);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setBootState('registering');
    setStatusMessage('Registering device...');
    setErrorMessage('');

    try {
      const cfg = config();
      localStorage.setItem('lightman_device_id', cfg.deviceId);
      localStorage.setItem('lightman_api_key', cfg.deviceApiKey);
      localStorage.setItem('lightman_device_name', deviceName || 'Display');
      localStorage.setItem('lightman_server_url', serverUrl);

      await checkRegistration();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Registration failed');
      setBootState('error');
    }
  }

  // --- RENDER ---

  // Checking / Loading / Registering / Registered state
  if (bootState === 'checking' || bootState === 'registered' || bootState === 'registering') {
    return (
      <main className="flex h-screen w-screen items-center justify-center bg-black">
        <style>{`
          @keyframes lm-spin { to { transform: rotate(360deg); } }
          @keyframes lm-fade-in {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @keyframes lm-pulse { 0%, 100% { opacity: 0.4; } 50% { opacity: 1; } }
        `}</style>
        <div
          className="text-center"
          style={{ animation: 'lm-fade-in 0.6s ease-out both' }}
        >
          <div className="mb-10">
            <h1
              className="text-5xl font-bold text-white tracking-tight"
              style={{ letterSpacing: '-0.02em' }}
            >
              LIGHTMAN
            </h1>
            <p
              className="text-sm mt-3"
              style={{
                color: '#525252',
                letterSpacing: '0.25em',
                textTransform: 'uppercase',
                fontWeight: 500,
              }}
            >
              Display Framework
            </p>
          </div>

          <div className="flex justify-center mb-8">
            <div
              style={{
                width: '36px',
                height: '36px',
                border: '2px solid rgba(255,255,255,0.08)',
                borderTopColor: 'rgba(255,255,255,0.7)',
                borderRadius: '50%',
                animation: 'lm-spin 0.8s linear infinite',
              }}
            />
          </div>

          <p
            className="text-sm"
            style={{
              color: '#737373',
              animation: 'lm-pulse 2s ease-in-out infinite',
            }}
          >
            {statusMessage}
          </p>
        </div>
      </main>
    );
  }

  // Error state
  if (bootState === 'error') {
    return (
      <main className="flex h-screen w-screen items-center justify-center bg-black">
        <style>{`
          @keyframes lm-fade-in {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }
        `}</style>
        <div
          className="text-center max-w-md px-8"
          style={{ animation: 'lm-fade-in 0.5s ease-out both' }}
        >
          <h1
            className="text-5xl font-bold text-white tracking-tight mb-2"
            style={{ letterSpacing: '-0.02em' }}
          >
            LIGHTMAN
          </h1>
          <p
            className="text-sm mb-10"
            style={{
              color: '#525252',
              letterSpacing: '0.25em',
              textTransform: 'uppercase',
              fontWeight: 500,
            }}
          >
            Display Framework
          </p>

          <div
            className="rounded-lg p-4 mb-8"
            style={{
              backgroundColor: 'rgba(127, 29, 29, 0.2)',
              border: '1px solid rgba(153, 27, 27, 0.5)',
            }}
          >
            <p className="text-sm" style={{ color: '#f87171' }}>
              {errorMessage}
            </p>
          </div>

          <button
            onClick={function () {
              checkRegistration();
            }}
            className="px-8 py-2.5 rounded-lg text-sm font-medium transition-all duration-200"
            style={{
              backgroundColor: '#fff',
              color: '#000',
              cursor: 'pointer',
              border: 'none',
            }}
            onMouseEnter={function (e) {
              (e.target as HTMLButtonElement).style.backgroundColor = '#e5e5e5';
            }}
            onMouseLeave={function (e) {
              (e.target as HTMLButtonElement).style.backgroundColor = '#fff';
            }}
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  // Registration form (unregistered state)
  return (
    <main className="flex h-screen w-screen items-center justify-center bg-black">
      <style>{`
        @keyframes lm-fade-in {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .lm-input {
          width: 100%;
          background-color: #0a0a0a;
          border: 1px solid #262626;
          border-radius: 8px;
          padding: 12px 16px;
          color: #fff;
          font-size: 14px;
          outline: none;
          transition: border-color 0.2s ease;
        }
        .lm-input:focus {
          border-color: #525252;
        }
        .lm-input::placeholder {
          color: #404040;
        }
        .lm-submit {
          width: 100%;
          background-color: #fff;
          color: #000;
          border: none;
          border-radius: 8px;
          padding: 12px;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.2s ease;
        }
        .lm-submit:hover {
          background-color: #e5e5e5;
        }
        .lm-submit:active {
          background-color: #d4d4d4;
        }
      `}</style>

      <div
        className="w-full max-w-md px-8"
        style={{ animation: 'lm-fade-in 0.6s ease-out both' }}
      >
        <div className="text-center mb-12">
          <h1
            className="text-5xl font-bold text-white tracking-tight"
            style={{ letterSpacing: '-0.02em' }}
          >
            LIGHTMAN
          </h1>
          <p
            className="text-sm mt-3"
            style={{
              color: '#525252',
              letterSpacing: '0.25em',
              textTransform: 'uppercase',
              fontWeight: 500,
            }}
          >
            Device Registration
          </p>
        </div>

        <form onSubmit={handleRegister}>
          <div className="mb-5">
            <label
              className="block mb-2"
              style={{
                color: '#737373',
                fontSize: '11px',
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                fontWeight: 500,
              }}
            >
              Server Address
            </label>
            <input
              type="text"
              value={serverUrl}
              onChange={function (e) {
                setServerUrl(e.target.value);
              }}
              placeholder="http://lightman-server.local"
              className="lm-input"
              required
            />
          </div>

          <div className="mb-7">
            <label
              className="block mb-2"
              style={{
                color: '#737373',
                fontSize: '11px',
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                fontWeight: 500,
              }}
            >
              Device Name
            </label>
            <input
              type="text"
              value={deviceName}
              onChange={function (e) {
                setDeviceName(e.target.value);
              }}
              placeholder="e.g., Zone A - Display 1"
              className="lm-input"
            />
          </div>

          <button type="submit" className="lm-submit">
            Connect
          </button>
        </form>

        {errorMessage && (
          <div
            className="mt-5 rounded-lg p-3"
            style={{
              backgroundColor: 'rgba(127, 29, 29, 0.2)',
              border: '1px solid rgba(153, 27, 27, 0.5)',
            }}
          >
            <p className="text-xs" style={{ color: '#f87171' }}>
              {errorMessage}
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
