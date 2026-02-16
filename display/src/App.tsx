import React, { useState, useCallback } from 'react';
import { hasCredentials, initFromProvisioning } from '@/lib/config';
import { AppShell } from '@/components/core/AppShell';
import { ProvisioningScreen } from '@/components/ProvisioningScreen';
import { TemplateRouter } from '@/components/TemplateRouter';
import { ErrorScreen } from '@/components/core/ErrorScreen';

// ==========================================
// URL Parsing
// ==========================================

function getSlugFromUrl(): string {
  // URL pattern: /display/{slug}
  var path = window.location.pathname;
  var prefix = '/display/';
  if (path.indexOf(prefix) === 0) {
    var slug = path.substring(prefix.length);
    // Remove trailing slash
    if (slug.charAt(slug.length - 1) === '/') {
      slug = slug.substring(0, slug.length - 1);
    }
    return slug;
  }
  return '';
}

function getQueryParam(name: string): string {
  var search = window.location.search;
  if (!search || search.length < 2) return '';
  var pairs = search.substring(1).split('&');
  for (var i = 0; i < pairs.length; i++) {
    var parts = pairs[i].split('=');
    if (decodeURIComponent(parts[0]) === name) {
      return parts.length > 1 ? decodeURIComponent(parts[1]) : '';
    }
  }
  return '';
}

// ==========================================
// App Component
// ==========================================

function App() {
  var slug = getSlugFromUrl();

  // Check for direct provisioning via query params
  var qDeviceId = getQueryParam('deviceId');
  var qApiKey = getQueryParam('apiKey');
  if (qDeviceId && qApiKey && !hasCredentials()) {
    initFromProvisioning(qDeviceId, qApiKey);
  }

  var isProvisionedTuple = useState(hasCredentials());
  var isProvisioned = isProvisionedTuple[0];
  var setIsProvisioned = isProvisionedTuple[1];

  var handleProvisioned = useCallback(function () {
    setIsProvisioned(true);
  }, [setIsProvisioned]);

  // No slug in URL — show error
  if (!slug) {
    return React.createElement(ErrorScreen, {
      message: 'No device slug in URL.\n\nExpected: /display/{device-slug}\n\nPlease check the URL.',
    });
  }

  // Not provisioned — show provisioning screen
  if (!isProvisioned) {
    return React.createElement(ProvisioningScreen, {
      slug: slug,
      onProvisioned: handleProvisioned,
    });
  }

  // Provisioned — render AppShell with template router
  return React.createElement(AppShell, {
    children: function (appConfig, templateType, instanceId) {
      return React.createElement(TemplateRouter, {
        config: appConfig,
        templateType: templateType,
        instanceId: instanceId,
      });
    },
  });
}

export { App };
